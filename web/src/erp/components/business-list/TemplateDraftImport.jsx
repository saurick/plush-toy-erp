import React, { useEffect, useRef, useState } from 'react'
import { Button, Space, Typography } from 'antd'
import { DownloadOutlined, UploadOutlined } from '@ant-design/icons'
import { AUTH_SCOPE, getToken } from '@/common/auth/auth'
import Table from '@/common/components/table/AppTable'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { message } from '@/common/utils/antdApp'
import {
  MAX_XLSX_FILE_BYTES,
  readTemplateRows,
  XlsxImportError,
} from '../../utils/xlsxWorkbook.mjs'
import { downloadBusinessWorkbook } from '../../utils/businessWorkbook.mjs'
import BusinessModal from './BusinessModal.jsx'
import { ToolbarButton } from './BusinessListLayout.jsx'

// 文件只能预填当前表单。保存、审批与过账仍由各自的业务页面完成。
export default function TemplateDraftImport({
  title,
  headers,
  guide,
  templateRows = [],
  prepare,
  apply,
  disabled,
  action = '带入新建草稿',
  label = '导入 Excel',
}) {
  const [open, setOpen] = useState(false)
  const [reading, setReading] = useState(false)
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(null)
  const input = useRef(null)
  const request = useRef(null)
  useEffect(() => () => request.current?.abort(), [])
  const close = () => {
    request.current?.abort()
    setPreview(null)
    setFileName('')
    setError('')
    setReading(false)
    setOpen(false)
  }
  const download = async () => {
    try {
      await downloadBusinessWorkbook(`${title}导入模板`, [
        { name: title, headers, rows: templateRows },
      ])
    } catch (err) {
      message.error(getActionErrorMessage(err, '下载模板'))
    }
  }
  const read = async (file) => {
    if (!file) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    const owner = getToken(AUTH_SCOPE.ADMIN)
    setPreview(null)
    setFileName(file.name)
    setReading(true)
    setError('')
    try {
      if (!/\.xlsx$/iu.test(file.name) || file.size > MAX_XLSX_FILE_BYTES) {
        throw new XlsxImportError(
          `请选择不超过 ${MAX_XLSX_FILE_BYTES / 1024 / 1024} MB 的 .xlsx 文件`
        )
      }
      const rows = await readTemplateRows(await file.arrayBuffer(), headers)
      signal.throwIfAborted()
      const draft = await prepare(rows, signal)
      if (signal.aborted) return
      if (getToken(AUTH_SCOPE.ADMIN) !== owner) {
        close()
        return
      }
      setPreview({ rows, draft, owner })
    } catch (err) {
      if (!signal.aborted) {
        setError(
          err instanceof XlsxImportError
            ? err.message
            : getActionErrorMessage(err, '核对导入文件')
        )
      }
    } finally {
      if (!signal.aborted) setReading(false)
    }
  }
  const confirm = async () => {
    if (!preview || disabled) return
    if (preview.owner !== getToken(AUTH_SCOPE.ADMIN)) {
      close()
      return
    }
    try {
      await apply(preview.draft)
      close()
    } catch (err) {
      setError(
        err instanceof XlsxImportError
          ? err.message
          : getActionErrorMessage(err, '带入表单')
      )
    }
  }
  return (
    <>
      <ToolbarButton
        icon={<UploadOutlined />}
        aria-label={label}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {label}
      </ToolbarButton>
      <BusinessModal
        open={open}
        size="recordDetails"
        destroyOnHidden
        title={`导入${title} Excel`}
        okText={action}
        okButtonProps={{ disabled: disabled || !preview || reading }}
        onOk={confirm}
        onCancel={close}
        cancelText="取消"
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <Space wrap>
            <Button
              icon={<DownloadOutlined />}
              aria-label="下载模板"
              onClick={download}
            >
              下载模板
            </Button>
            <input
              type="file"
              accept=".xlsx"
              hidden
              ref={input}
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                read(file)
              }}
            />
            <Button loading={reading} onClick={() => input.current?.click()}>
              {fileName ? '重新选择文件' : '选择文件'}
            </Button>
            <Typography.Text>{fileName}</Typography.Text>
          </Space>
          <Typography.Text>
            {guide} 带 *
            的列必填，编号按文本填写。文件只用于预填，核对后仍需在表单中确认。
          </Typography.Text>
          {error && (
            <Typography.Text role="alert" type="danger">
              {error}
            </Typography.Text>
          )}
          {preview && (
            <>
              <Typography.Text role="status">
                {preview.draft.summary}
              </Typography.Text>
              <Table
                size="small"
                rowKey="rowNumber"
                dataSource={preview.rows}
                columns={[
                  {
                    title: '原表行',
                    dataIndex: 'rowNumber',
                    width: 76,
                    fixed: 'left',
                  },
                  ...(preview.draft.labels
                    ? [
                        {
                          title: '匹配结果',
                          key: 'matched',
                          width: 220,
                          render: (_, row) =>
                            preview.draft.labels.get(row.rowNumber),
                        },
                      ]
                    : []),
                  ...headers.map((header, i) => ({
                    title: header,
                    key: header,
                    width: 150,
                    render: (_, row) => row.values[i] || '—',
                  })),
                ]}
                scroll={{ x: headers.length * 150 + 300 }}
                pagination={{ pageSize: 10, showSizeChanger: false }}
              />
            </>
          )}
        </Space>
      </BusinessModal>
    </>
  )
}
