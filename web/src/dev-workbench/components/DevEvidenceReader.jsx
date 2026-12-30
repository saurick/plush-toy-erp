import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { FilePdfOutlined, FileTextOutlined, PictureOutlined, ZoomInOutlined, ZoomOutOutlined } from '@ant-design/icons'
import { Button, Space } from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import Table from '@/common/components/table/AppTable'
import SearchInput from '@/common/components/SearchInput'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { useWorkbenchPanelFocus, WorkbenchNotice } from './WorkbenchPattern.jsx'
import { evidenceType, readEvidence, receiptRows, requestResultLabel } from '../config/devEvidenceReading.mjs'
import { useWorkbenchPagination } from '../config/devPagination.mjs'
import '../styles/dev-evidence-reader.css'

const Reading = createContext(null)

export function EvidenceReader({ batch, scope, children }) {
  const [selection, select] = useState(null)
  const { remember, close, afterOpenChange } = useWorkbenchPanelFocus()
  // 更换环节、批次或重读报告时丢弃旧请求，即使新批次有同名凭据。
  if (selection && (selection.batch !== batch || selection.scope !== scope)) select(null)
  const reader = useMemo(() => ({
    file: selection?.file,
    open(file, label, trigger) {
      remember(trigger)
      select({ batch, scope, file, label })
    },
  }), [batch, scope, selection, remember])
  return (
    <Reading.Provider value={reader}>
      {children}
      <AppPanel
        title={selection?.label}
        sidePanel={{ purpose: 'evidence', initialRatio: 0.45 }}
        open={Boolean(selection)}
        onClose={() => { close(); select(null) }}
        afterOpenChange={afterOpenChange}
        closable={{ placement: 'end', 'aria-label': '关闭凭据' }}
        destroyOnHidden
      >
        {selection && <EvidenceBody key={selection.file} {...selection} />}
      </AppPanel>
    </Reading.Provider>
  )
}

export function EvidenceButton({ file, label }) {
  const reader = useContext(Reading)
  const type = evidenceType(file)
  if (!type) return <span>{label}（不支持在线查阅）</span>
  const Icon = type.startsWith('image/') ? PictureOutlined : type === 'application/pdf' ? FilePdfOutlined : FileTextOutlined
  const title = label.replace(/^下载\s*/u, '') || '查看凭据'
  return (
    <button
      type="button"
      className="erp-evidence-entry"
      aria-haspopup="dialog"
      aria-pressed={reader.file === file}
      onClick={(event) => reader.open(file, title, event.currentTarget)}
    >
      <Icon aria-hidden="true" /><span>{title}</span>
    </button>
  )
}

export function EvidenceBody({ batch, file, label }) {
  const [content, setContent] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const failed = () => setContent({ error: '无法读取凭据，请核对文件格式或重新读取。' })
  useEffect(() => {
    const controller = new AbortController()
    let url
    readEvidence(batch, file, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      if (result.blob) url = URL.createObjectURL(result.blob)
      setContent({ ...result, url })
    }).catch(() => { if (!controller.signal.aborted) failed() })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [batch, file, attempt])
  if (!content) return <p role="status">正在读取凭据…</p>
  if (content.error) {
    return (
      <WorkbenchNotice
        tone="warning"
        title={content.error}
        action={<Button onClick={() => { setContent(null); setAttempt(attempt + 1) }}>重新读取凭据</Button>}
      />
    )
  }
  if (content.type === 'application/pdf') {
    return navigator.pdfViewerEnabled === false
      ? <p role="status">当前浏览器未启用 PDF 阅读器，请开启后重新查看。</p>
      : <iframe className="erp-evidence-pdf" title={label} src={`${content.url}#toolbar=0&view=FitH`} />
  }
  if (content.url) return <Screenshot src={content.url} label={label} onError={failed} />
  if (content.text) return <pre className="erp-evidence-text">{content.text}</pre>
  if (content.handoff) return <HandoffReceipt receipt={content.handoff} />
  return <ReceiptFields value={content.value} />
}

function Screenshot({ src, label, onError }) {
  const [zoom, setZoom] = useState(100)
  return (
    <div className="erp-evidence-image">
      <Space wrap>
        <Button aria-label="缩小截图" icon={<ZoomOutOutlined />} disabled={zoom <= 100} onClick={() => setZoom(zoom - 50)} />
        <span aria-live="polite">{zoom}%</span>
        <Button aria-label="放大截图" icon={<ZoomInOutlined />} disabled={zoom >= 500} onClick={() => setZoom(zoom + 50)} />
        <Button disabled={zoom === 100} onClick={() => setZoom(100)}>适应宽度</Button>
      </Space>
      <div className="erp-evidence-image__viewport" role="region" aria-label="截图预览">
        <img alt={label} src={src} onError={onError} style={{ width: `${zoom}%` }} />
      </div>
    </div>
  )
}

function ReceiptFields({ value }) {
  const [search, setSearch] = useState('')
  const rows = useMemo(() => receiptRows(value).map((row, id) => ({ ...row, id })), [value])
  const query = search.trim().toLowerCase()
  const visible = query ? rows.filter((row) => [row.path, row.field, row.value].some((field) => field.toLowerCase().includes(query))) : rows
  const pagination = useWorkbenchPagination(visible.length, query)
  return (
    <div className="erp-evidence-records">
      <SearchInput aria-label="查找回执字段或内容" placeholder="查找回执字段或内容" value={search} onFilter={setSearch} allowClear />
      <Table
        size="small"
        rowKey="id"
        dataSource={visible}
        pagination={pagination}
        columns={[
          {
            title: '记录与字段',
            dataIndex: 'path',
            width: '46%',
            render: (path, row) => query && row.field.toLowerCase().includes(query) && !path.toLowerCase().includes(query)
              ? <>{path}<br /><code>{row.field}</code></> : path,
          },
          { title: '实际值', dataIndex: 'value' },
        ]}
      />
    </div>
  )
}

const roleNames = { quality: '品质', warehouse: '仓库', purchase: '采购' }
const stages = { received: '收货登记', pass: '判定合格', reject: '判定拒收', inbound: '确认入库', draft: '创建退厂草稿', disposed: '确认退厂' }
const states = { SUBMITTED: '待判定', PASSED: '合格', REJECTED: '拒收', DRAFT: '草稿', POSTED: '已过账' }
const operations = {
  pass_quality_inspection: '判定合格',
  reject_quality_inspection: '判定拒收',
  post_purchase_receipt: '确认入库',
  create_purchase_rejection_disposition: '创建退厂草稿',
  post_purchase_rejection_disposition: '确认退厂',
}

function HandoffReceipt({ receipt }) {
  const [view, setView] = useState('comparison')
  return (
    <div className="erp-evidence-records">
      <Segmented
        aria-label="交接回执视图"
        value={view}
        options={[{ label: '交接对照', value: 'comparison' }, { label: '回执字段', value: 'fields' }]}
        onChange={setView}
      />
      {view === 'comparison' ? <Handoff receipt={receipt} /> : <ReceiptFields value={receipt} />}
    </div>
  )
}

function Handoff({ receipt }) {
  const [section, select] = useState('database')
  const { entries, browserRPC } = receipt
  const [all, setAll] = useState(false)
  const actions = browserRPC.filter(({ method }) => Object.hasOwn(operations, method))
  const requests = all || !actions.length ? browserRPC : actions
  const pagination = useWorkbenchPagination(requests.length, all)
  return (
    <div className="erp-evidence-records">
      <Segmented
        aria-label="交接对照内容"
        value={section}
        onChange={select}
        options={[
          { value: 'database', label: '数据库读回' },
          { value: 'tasks', label: '任务入口' },
          { value: 'requests', label: '页面请求' },
        ]}
      />
      <section hidden={section !== 'database'}>
        <h3>数据库读回 · {receipt.stages.length} 次</h3>
        <div className="erp-dev-tool-table-wrap">
          <AppReadTable className="erp-dev-tool-table" data-layout="compact" aria-label="数据库读回">
            <colgroup><col width="25%" /><col width="43%" /><col width="32%" /></colgroup>
            <thead><tr><th>执行后</th><th>行号 · 质检 · 余额</th><th>整单流水与退厂</th></tr></thead>
            <tbody>
              {receipt.stages.map(({ key, lines, txns, dispositions }) => (
                <tr key={key}>
                  <th scope="row">{stages[key] ?? key}</th>
                  <td>
                    {lines.map((line) => (
                      <div key={line.id}>{line.id} · {states[line.status] ?? line.status} · {line.balance ?? '未记录'}{line.unit}</div>
                    ))}
                  </td>
                  <td>
                    流水 {txns.length} 笔
                    {txns.map((txn) => <div key={txn.id}>行 {txn.source_line_id} · {txn.txn_type === 'IN' ? '入库' : txn.txn_type} {txn.quantity}{lines.find((line) => line.id === txn.source_line_id)?.unit}</div>)}
                    {dispositions.map((item) => (
                      <div key={item.id}>
                        行 {item.purchase_receipt_item_id} · 退厂{states[item.status] ?? item.status} {item.quantity}{lines.find((line) => line.id === item.purchase_receipt_item_id)?.unit}
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </AppReadTable>
        </div>
      </section>
      <section hidden={section !== 'tasks'}>
        <h3>任务入口 · {entries.length} 项</h3>
        <Table
          size="small"
          rowKey="task"
          dataSource={entries}
          pagination={false}
          columns={[
            { title: '岗位', dataIndex: 'role', width: 72, render: (role) => roleNames[role] ?? role },
            { title: '任务编号', dataIndex: 'task', width: 92 },
            { title: '执行时入口', dataIndex: 'entry' },
          ]}
        />
      </section>
      <section hidden={section !== 'requests'}>
        <Space wrap>
          <h3>页面请求 · {requests.length} 次</h3>
          {actions.length > 0 && actions.length < browserRPC.length ? (
            <Segmented
              aria-label="页面请求范围"
              options={[{ value: 'actions', label: '办理请求' }, { value: 'all', label: '全部请求' }]}
              value={all ? 'all' : 'actions'}
              onChange={(value) => setAll(value === 'all')}
            />
          ) : null}
        </Space>
        <Table
          size="small"
          rowKey="requestID"
          dataSource={requests}
          pagination={pagination}
          columns={[
            {
              title: '岗位与动作',
              dataIndex: 'method',
              width: '38%',
              render: (method, row) => <>{roleNames[row.role] ?? row.role} · {operations[method] ?? method}</>,
            },
            { title: '请求编号', dataIndex: 'requestID' },
            {
              title: '接口结果',
              dataIndex: 'code',
              render: (code) => <>{requestResultLabel(code)}{Number.isSafeInteger(code) && <code> {code}</code>}</>,
            },
          ]}
        />
      </section>
    </div>
  )
}
