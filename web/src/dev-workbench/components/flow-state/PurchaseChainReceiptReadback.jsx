import { useEffect, useId, useRef, useState } from 'react'
import { Button, Input, Space } from 'antd'
import { Link } from 'react-router-dom'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { listFinanceFacts } from '@/common/api/financeReadApi.mjs'
import { listWorkflowTaskEvents, listWorkflowTasks } from '@/common/api/workflowReadApi.mjs'
import { AUTH_SESSION_CHANGED_EVENT, getLoginPath, getToken } from '@/common/auth/auth'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { BUSINESS_ROUTE_PATHS } from '@/common/consts/businessRoutePaths.mjs'
import { getWorkflowTaskEventStatusLabel } from '@/common/consts/workflowTaskStatusLabels.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { workflowTaskLinkPath } from '@/common/utils/workflowTaskLinkPath.mjs'
import { WorkbenchFacts } from '../WorkbenchPattern.jsx'
import { PURCHASE_CHAIN_KEY } from '../../config/devPurchaseChainContracts.mjs'
import { devERPFrontendURL, devFlowExplorerChainURL } from '../../config/devRoutes.mjs'
import {
  PURCHASE_RECEIPT_SOURCE as SOURCE,
  readEvidencePage,
  readPurchaseReceipt,
  readPurchaseReceiptInbound,
} from './purchaseReceiptEvidence.mjs'

const TASK_SOURCE = 'purchase_receipt'
const PAGE_LIMIT = 20
const idle = { status: 'idle' }

function erpLink(path, params) {
  return `${path}?${new URLSearchParams(params)}`
}

function ERPLink({ to, children }) {
  return <Link to={to} target="_blank" rel="noopener noreferrer">{children}</Link>
}

async function readSourceTask(receipt, group, options) {
  const page = readEvidencePage(await listWorkflowTasks({ source_type: TASK_SOURCE, source_id: receipt.id, task_group: group, limit: 2 }, options), 'tasks', (row) => row.source_type === TASK_SOURCE && row.source_id === receipt.id && row.task_group === group)
  if (page.total > 1) throw new Error('同一收货单的岗位记录无法唯一对应。')
  const task = page.rows[0]
  if (!task) return null
  let events = null
  try {
    const response = await listWorkflowTaskEvents(task.id, options)
    events = response.items.filter((event) => event.task_id === task.id)
  } catch {
    // The task can remain readable even when event access is unavailable.
  }
  return { task, events }
}

async function readLinkedEvidence(receipt, options) {
  const query = { source_type: SOURCE, source_id: receipt.id, limit: PAGE_LIMIT }
  const matchSource = (row) => row.source_type === SOURCE && row.source_id === receipt.id
  const [warehouse, finance, inventory, payable] = await Promise.allSettled([
    readSourceTask(receipt, 'handoff_receipt_inbound', options),
    readSourceTask(receipt, 'handoff_receipt_payable', options),
    readPurchaseReceiptInbound(receipt, options),
    listFinanceFacts({ ...query, fact_type: 'PAYABLE' }, options).then((data) => readEvidencePage(data, 'finance_facts', (row) => matchSource(row) && row.fact_type === 'PAYABLE')),
  ])
  return { warehouse, finance, inventory, payable }
}

function errorText(error, action) {
  return getActionErrorMessage(error, action, { fallback: '无法读取，请确认当前账号有权限，然后重新核对。' })
}

function TaskEvidence({ result }) {
  if (result.status === 'rejected') return errorText(result.reason, '读取待办')
  if (!result.value) return '当前账号未读到该收货单的对应待办。'
  const { task, events } = result.value
  const created = events?.find((event) => event.event_type === 'created')
  const activated = events?.find((event) => event.event_type === 'status_changed' && event.to_status_key === 'ready')
  return (
    <>
      <ERPLink to={workflowTaskLinkPath(task.id)}>{task.task_name || '打开待办'}</ERPLink>
      <span> · {getWorkflowTaskEventStatusLabel(task.task_status_key) || '状态待核对'}</span>
      {task.blocked_reason ? <p>{task.blocked_reason}</p> : null}
      <p>{created ? '已读到创建记录' : '未读到创建记录'} · {activated ? '已读到进入可办的记录' : created?.to_status_key === 'ready' ? '创建时即可办理' : '未读到进入可办的记录'}</p>
    </>
  )
}

function InventoryEvidence({ result }) {
  if (result.status === 'rejected') return errorText(result.reason, '读取入库流水')
  const { rows, total } = result.value
  if (!total) return '当前账号未读到该收货单的入库流水。'
  return (
    <>
      <ul>
        {rows.map((row) => <li key={row.id}>流水 #{row.id} · 收货行 #{row.source_line_id} · 入库数量 {row.quantity}</li>)}
      </ul>
      {rows.length < total ? <p>已显示 {rows.length} 条，共 {total} 条。完整记录在库存页面查看。</p> : null}
    </>
  )
}

function PayableEvidence({ result, receipt }) {
  if (result.status === 'rejected') return errorText(result.reason, '读取应付')
  const { rows, total } = result.value
  if (!total) return '当前账号未读到该收货单的应付记录。'
  return (
    <>
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            <ERPLink to={erpLink(BUSINESS_ROUTE_PATHS.payables, { source_type: SOURCE, source_id: receipt.id, fact_id: row.id })}>{row.fact_no}</ERPLink>
            {' · '}{({ DRAFT: '草稿', POSTED: '已过账', SETTLED: '已结清', CANCELLED: '已取消' })[row.status] || '状态待核对'}
          </li>
        ))}
      </ul>
      {rows.length < total ? <p>已显示 {rows.length} 条，共 {total} 条。完整记录在应付页面查看。</p> : null}
    </>
  )
}

export default function PurchaseChainReceiptReadback({ open, onClose, onAfterOpenChange }) {
  const inputID = useId()
  const pending = useRef(null)
  const [value, setValue] = useState('')
  const [readback, setReadback] = useState(idle)
  const clear = () => {
    pending.current?.abort()
    setReadback(idle)
  }

  useEffect(() => {
    let token = getToken()
    const reset = () => {
      const current = getToken()
      if (current === token) return
      token = current
      pending.current?.abort()
      setValue('')
      setReadback(idle)
    }
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, reset)
    window.addEventListener('storage', reset)
    return () => {
      pending.current?.abort()
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, reset)
      window.removeEventListener('storage', reset)
    }
  }, [])

  const submit = async (event) => {
    event.preventDefault()
    clear()
    const keyword = value.trim()
    if (!keyword) return
    if (!getToken()) {
      setReadback({ status: 'login' })
      return
    }
    const controller = new AbortController()
    const options = { signal: controller.signal }
    pending.current = controller
    setReadback({ status: 'loading' })
    try {
      const receipt = await readPurchaseReceipt(keyword, options)
      if (controller.signal.aborted) return
      if (!receipt) {
        setReadback({ status: 'error', message: '未找到可唯一核对的收货单。请检查完整单号、ID 或账号权限。' })
        return
      }
      const evidence = await readLinkedEvidence(receipt, options)
      if (!controller.signal.aborted) setReadback({ status: 'ready', receipt, evidence })
    } catch (error) {
      if (!controller.signal.aborted) setReadback({ status: 'error', message: errorText(error, '核对收货单') })
    }
  }

  const { receipt, evidence } = readback
  const erpPort = import.meta.env.PLUSH_LOCAL_ERP_WEB_PORT
  const standalone = erpPort || import.meta.env.PLUSH_STANDALONE_WORKBENCH
  const erpExplorer = erpPort ? devERPFrontendURL(
    new URL(devFlowExplorerChainURL(PURCHASE_CHAIN_KEY, 'purchase_lot'), window.location.origin), erpPort,
  ) : ''
  const erpReceipts = erpPort ? devERPFrontendURL(
    new URL(BUSINESS_ROUTE_PATHS.purchaseReceipts, window.location.origin), erpPort,
  ) : ''
  return (
    <AppPanel
      title="核对同一张收货单"
      open={open}
      width="min(640px, 100vw)"
      afterOpenChange={onAfterOpenChange}
      onClose={() => { clear(); onClose() }}
    >
      {standalone ? (
        <>
          <p>请在 ERP 采购入库页面按单号查找，再从原单查看相关任务和库存变动。</p>
          {erpReceipts ? (
            <>
              <Space wrap>
                <ToolbarButton href={erpReceipts} target="_blank" rel="noopener noreferrer">打开 ERP 采购入库</ToolbarButton>
                <ToolbarButton href={erpExplorer} target="_blank" rel="noopener noreferrer">在 ERP 开发站核对</ToolbarButton>
              </Space>
              <p>在已登录的 ERP 开发站按当前账号权限核对关联记录。</p>
            </>
          ) : null}
        </>
      ) : (
        <form onSubmit={submit}>
          <label htmlFor={inputID}>采购收货单号或 ID</label>
          <Space.Compact block>
            <Input
              id={inputID}
              autoComplete="off"
              allowClear
              maxLength={100}
              value={value}
              onChange={(event) => { clear(); setValue(event.target.value) }}
            />
            <Button
              htmlType="submit"
              type="primary"
              aria-label="读取记录"
              aria-busy={readback.status === 'loading'}
              loading={readback.status === 'loading'}
              disabled={!value.trim()}
            >
              读取记录
            </Button>
          </Space.Compact>
        </form>
      )}
      {readback.status === 'loading' ? <p role="status">正在核对收货单及关联记录…</p> : null}
      {readback.status === 'login' ? (
        <Space wrap role="alert">
          <span>登录后可核对当前账号可见的收货单。</span>
          <ToolbarButton href={getLoginPath()} target="_blank" rel="noopener noreferrer">请先登录 ERP</ToolbarButton>
        </Space>
      ) : null}
      {readback.status === 'error' ? <p role="alert">{readback.message}</p> : null}
      {receipt ? (
        <section className="erp-dev-reading-section" aria-label="同单读回">
          <h3>{receipt.receipt_no}</h3>
          <Space wrap role="group" aria-label="收货单原始记录">
            <ToolbarButton href={erpLink(BUSINESS_ROUTE_PATHS.purchaseReceipts, { receipt_id: receipt.id })} target="_blank" rel="noopener noreferrer">
              打开采购入库单 #{receipt.id}
            </ToolbarButton>
            {evidence.inventory.status === 'fulfilled' && evidence.inventory.value.total > 0 && (
              <ToolbarButton href={erpLink(BUSINESS_ROUTE_PATHS.inventory, { view: 'txns', source_type: SOURCE, source_id: receipt.id })} target="_blank" rel="noopener noreferrer">
                打开库存变动记录
              </ToolbarButton>
            )}
          </Space>
          <WorkbenchFacts
            items={[
              { label: '逐行处理', value: `已入库 ${receipt.posted_lines} 行 · 待办结 ${receipt.pending_inbound_lines} 行` },
              { label: '仓库待办', value: <TaskEvidence result={evidence.warehouse} /> },
              { label: '入库流水', value: <InventoryEvidence result={evidence.inventory} /> },
              { label: '财务待办', value: <TaskEvidence result={evidence.finance} /> },
              { label: '应付记录', value: <PayableEvidence result={evidence.payable} receipt={receipt} /> },
            ]}
          />
        </section>
      ) : null}
    </AppPanel>
  )
}
