import React, { useEffect, useId, useRef, useState } from 'react'
import {
  CloseOutlined, EditOutlined,
  InfoCircleOutlined, RollbackOutlined, UndoOutlined,
} from '@ant-design/icons'
import { Alert, Button, Spin } from 'antd'
import AppPagination from '@/common/components/pagination/AppPagination'
import { AUTH_SCOPE } from '@/common/auth/auth'
import { ADMIN_BASE_PATH } from '@/common/utils/adminRpc'
import { RpcDomain, RpcMethod } from '@/common/consts/rpcMethods.generated.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { JsonRpc } from '@/common/utils/jsonRpc'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import { auditComparison, auditResultFields, documentActionTone, isHistoryDocumentType, resultRunLength } from '../../utils/auditEvidence.mjs'
import { formatWorkflowTaskEventTime } from '../../utils/workflowTaskEventPresentation.mjs'
import { BusinessCopyField } from './BusinessCopyButton.jsx'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import { BusinessEventMark, BusinessStateText } from './BusinessEventMark.jsx'
import './documentStatusHistory.css'

const rpc = new JsonRpc({ url: RpcDomain.ADMIN, basePath: ADMIN_BASE_PATH, authScope: AUTH_SCOPE.ADMIN })

const actionIcons = {
  adjust_plan: EditOutlined,
  complete_terms: EditOutlined,
  update_delivery: EditOutlined,
  reject: RollbackOutlined,
  finance_reject: RollbackOutlined,
  boss_reject: RollbackOutlined,
  finance_reject_request: RollbackOutlined,
  reverse: UndoOutlined,
}

export function DocumentAction({ event, children }) {
  const tone = documentActionTone(event)
  const Icon = event.event_key === 'reject' && tone === 'danger' ? CloseOutlined
    : Object.hasOwn(actionIcons, event.event_key) ? actionIcons[event.event_key] : null
  return (
    <span className="erp-status-action" data-business-tone={tone}>
      <BusinessEventMark tone={tone}>{Icon && <Icon />}</BusinessEventMark>
      <strong>{children}</strong>
    </span>
  )
}

function HistoryEntry({ event, missing, renderRisk }) {
  const comparison = auditComparison(event)
  const fields = auditResultFields(event, { groupResultOnly: true })
  const references = event.payload?.references || []
  return (
    <li className="erp-status-history__entry">
      <div className="erp-status-history__head">
        <DocumentAction event={event}>{event.action_label}</DocumentAction>
        <span className="erp-status-history__actor">
          <span>{event.actor_name || '操作人未记录'}{event.actor_current && <span className="erp-status-history__account">（当前账号）</span>}</span>
          {renderRisk?.(event)}
        </span>
        <time>{formatWorkflowTaskEventTime(event.created_at_iso || event.created_at)}</time>
      </div>
      {comparison && (
        <div className="erp-status-history__change">
          {comparison.title !== '状态变化' && <span>{comparison.title}</span>}
          <span>{comparison.before} <span aria-label="变更为">→</span> <strong><BusinessStateText tone={comparison.afterTone}>{comparison.after}</BusinessStateText></strong></span>
        </div>
      )}
      {fields.length + references.length > 0 && (
        <dl>
          {fields.map(([label, value, tone]) => <React.Fragment key={label}><dt>{label}</dt><dd><BusinessStateText tone={tone}>{value}</BusinessStateText></dd></React.Fragment>)}
          {references.map(({ label, value }, index) => <React.Fragment key={index}><dt>{label}</dt><dd>{value}</dd></React.Fragment>)}
        </dl>
      )}
      {missing > 0 && (
        <div className="erp-status-history__note">
          <InfoCircleOutlined aria-hidden="true" />
          <span>{missing === 1 ? '本条历史记录' : `以上 ${missing} 条历史记录`}未保存变更前后的状态。</span>
        </div>
      )}
    </li>
  )
}

export function DocumentStatusTimeline({ events, label = '单据状态记录', renderRisk }) {
  return (
    <ol className="erp-status-history__timeline" aria-label={label}>
      {events.map((event, index) => (
        <HistoryEntry key={index} event={event} renderRisk={renderRisk} missing={resultRunLength(events, index)} />
      ))}
    </ol>
  )
}

// 查阅页可在右栏和弹窗之间切换，读取与分页跟随单据和权限，不跟随容器挂载。
export function useDocumentStatusHistory({ type, id, number, inline = false, profile }) {
  const context = useBusinessPageContext()
  const identity = adminAccessRequestIdentity(profile || context?.adminProfile)
  const scope = Number.isSafeInteger(id) && id > 0 && isHistoryDocumentType(type)
    ? JSON.stringify([identity, type, id]) : null
  const [previousScope, setPreviousScope] = useState(scope)
  const [expanded, setExpanded] = useState(!inline)
  const [offset, setOffset] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)
  const ref = useRef(null)
  const bodyID = useId()
  if (scope !== previousScope) {
    setPreviousScope(scope)
    setExpanded(!inline)
    setOffset(0)
    setAttempt(0)
    setResult(null)
  }
  useEffect(() => {
    if (!scope || !expanded) return undefined
    const controller = new AbortController()
    const params = { document_type: type, document_id: id, offset }
    rpc.call(RpcMethod.admin.LIST_DOCUMENT_HISTORY, params, { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return
      if (!Array.isArray(data?.events) || data.offset !== offset || !Number.isSafeInteger(data.total) || data.total < 0 ||
        !Number.isSafeInteger(data.limit) || data.limit <= 0 || data.events.length !== Math.max(0, Math.min(data.limit, data.total - offset))) {
        throw new Error('Invalid document history')
      }
      setResult(data)
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ offset, error: getActionErrorMessage(error, '读取单据状态记录') })
    })
    return () => controller.abort()
  }, [scope, type, id, offset, expanded, attempt])
  if (!scope) return null
  const page = result?.offset === offset ? result : null
  return (
    <div className="erp-status-history" ref={ref}>
      {inline && (
        <Button
          aria-expanded={expanded}
          aria-controls={bodyID}
          onClick={() => {
            setResult(null)
            setOffset(0)
            setExpanded(!expanded)
          }}
        >
          {expanded ? '收起状态记录' : '查看状态记录'}
        </Button>
      )}
      <div id={bodyID} hidden={!expanded}>
        {number && (
          <div className="erp-status-history__summary">
            <BusinessCopyField label="单号" value={number}>{number}</BusinessCopyField>
            {page?.total > 0 && <span>共 {page.total} 条 · 最近在前</span>}
          </div>
        )}
        {expanded && (!page ? <span role="status"><Spin size="small" /> 正在读取状态记录…</span>
          : page.error ? <Alert showIcon type="error" message={page.error} action={<Button onClick={() => { setResult(null); setAttempt((v) => v + 1) }}>重试</Button>} />
            : (
              <>
                {page.events.length ? (
                  <DocumentStatusTimeline
                    events={page.events.map((row) => ({
                      source: 'business',
                      event_type: type,
                      event_key: row.event_key,
                      action_label: row.action_label,
                      actor_name: row.actor_name,
                      actor_current: row.actor_current,
                      created_at: row.created_at,
                      payload: row,
                    }))}
                  />
                ) : <p role="status">暂无可查看的状态记录</p>}
                {(page.total > page.limit || offset > 0) && (
                  <AppPagination
                    current={Math.floor(offset / page.limit) + 1}
                    total={page.total}
                    pageSize={page.limit}
                    showSizeChanger={false}
                    onChange={(value) => {
                      setOffset((value - 1) * page.limit)
                      ref.current?.scrollIntoView({ block: 'start' })
                    }}
                  />
                )}
              </>
            ))}
      </div>
    </div>
  )
}

export default function DocumentStatusHistory(props) {
  return useDocumentStatusHistory(props)
}
