import React, { useEffect, useRef, useState } from 'react'
import { Button, Space, Typography } from 'antd'
import { AUTH_SCOPE, getToken } from '@/common/auth/auth'
import Table from '@/common/components/table/AppTable'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { downloadBlob } from '@/common/utils/downloadBlob.mjs'
import { businessWorkbookBlob } from '../../utils/businessWorkbook.mjs'
import { WorkbookIssue } from '../../utils/detailWorkbook.mjs'
import { currentBusinessDate } from '../../utils/businessDate.mjs'
import BusinessModal from './BusinessModal.jsx'

export default function DetailWorkbookModal({ request, onClose }) {
  const [progress, setProgress] = useState('')
  const [sheets, setSheets] = useState([])
  const [tab, setTab] = useState(0)
  const [error, setError] = useState('')
  const active = useRef(null)
  const { title, load, scope, single } = request
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const owner = getToken(AUTH_SCOPE.ADMIN)
    const current = () =>
      !signal.aborted && owner === getToken(AUTH_SCOPE.ADMIN)
    active.current = { signal, current }
    const report = (count, total) => {
      if (current()) setProgress(`已核对 ${count} / ${total} 张`)
    }
    load(signal, report)
      .then((result) => {
        if (!current()) return
        if (!result[0].rows.length) {
          throw new WorkbookIssue('当前范围没有可导出的明细')
        }
        if (single && !result[1].rows.length) {
          throw new WorkbookIssue('本单尚无实际出货记录，放行后仍需登记出货')
        }
        setSheets(result)
        if (single) setTab(1)
      })
      .catch((err) => {
        if (current()) {
          setError(
            err instanceof WorkbookIssue
              ? err.message
              : getActionErrorMessage(err, '读取导出明细')
          )
        }
      })
    return () => controller.abort()
  }, [load, single])
  const download = async () => {
    const operation = active.current
    try {
      if (!operation.current()) return
      const blob = await businessWorkbookBlob(sheets)
      if (operation.current()) {
        downloadBlob(blob, `${title}-${currentBusinessDate()}.xlsx`)
        onClose()
      }
    } catch (err) {
      if (operation.current()) {
        setError(getActionErrorMessage(err, '生成 Excel'))
      }
    }
  }
  const sheet = sheets[tab]
  return (
    <BusinessModal
      open
      size="recordDetails"
      title={title}
      onCancel={onClose}
      okText="下载 Excel"
      cancelText="关闭"
      okButtonProps={{ disabled: !sheet }}
      onOk={download}
    >
      <Space direction="vertical" style={{ width: '100%' }}>
        <Typography.Text role="status">
          {scope}
          {sheet ? ' · 已就绪' : !error && ` · ${progress || '正在读取明细…'}`}
        </Typography.Text>
        {error && (
          <Typography.Text type="danger" role="alert">
            {error}
          </Typography.Text>
        )}
        {sheet && (
          <>
            <Space wrap>
              {sheets.map((entry, i) => (
                <Button
                  key={entry.name}
                  aria-pressed={i === tab}
                  type={i === tab ? 'primary' : 'default'}
                  onClick={() => setTab(i)}
                >
                  {entry.name} · {entry.rows.length} 行
                </Button>
              ))}
            </Space>
            {request.note && (
              <Typography.Text type="secondary">{request.note}</Typography.Text>
            )}
            <Table
              key={sheet.name}
              size="small"
              rowKey="index"
              columns={sheet.headers.map((name, index) => ({
                title: name,
                width: 144,
                key: name,
                render: (_, row) => row.values[index] ?? '—',
              }))}
              dataSource={sheet.rows.map((values, index) => ({
                values,
                index,
              }))}
              pagination={{ pageSize: 10, showSizeChanger: false }}
              scroll={{ x: sheet.headers.length * 144 }}
            />
          </>
        )}
      </Space>
    </BusinessModal>
  )
}
