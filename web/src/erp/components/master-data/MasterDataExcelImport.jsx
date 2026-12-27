import React, { useEffect, useRef, useState } from 'react'
import { Button, Space, Typography } from 'antd'
import { DownloadOutlined, UploadOutlined } from '@ant-design/icons'
import { AUTH_SCOPE, getToken } from '@/common/auth/auth'
import Table from '@/common/components/table/AppTable'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { message } from '@/common/utils/antdApp'
import BusinessModal from '../business-list/BusinessModal.jsx'
import { ToolbarButton } from '../business-list/BusinessListLayout.jsx'
import { listAllProducts, listAllUnits } from '../../api/masterDataOrderApi.mjs'
import { LIFECYCLE_SCOPE } from '../../utils/lifecycleScope.mjs'
import { downloadBusinessWorkbook } from '../../utils/businessWorkbook.mjs'
import {
  MAX_XLSX_FILE_BYTES,
  XlsxImportError,
} from '../../utils/xlsxWorkbook.mjs'
import {
  createMasterRows,
  masterImportFields,
  masterTemplate,
  previewMasterRows,
  readMasterRows,
} from '../../utils/masterDataWorkbook.mjs'

export default function MasterDataExcelImport({
  config,
  adminProfile,
  onSaved,
}) {
  const type = config.recordKey
  const columns = masterImportFields(type, adminProfile)
  if (!columns.length) return null
  const key = [
    adminProfile.id || adminProfile.user_id,
    type,
    ...masterTemplate(columns),
  ].join(':')
  return (
    <ImportPanel
      key={key}
      config={config}
      columns={columns}
      onSaved={onSaved}
    />
  )
}

function ImportPanel({ config, columns, onSaved }) {
  const { recordKey: type, entityLabel: label } = config
  const [open, setOpen] = useState(false)
  const [fileName, setFileName] = useState('')
  const [rows, setRows] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const input = useRef(null)
  const active = useRef(null)
  useEffect(() => () => active.current?.controller.abort(), [])
  const headers = masterTemplate(columns)
  const valid = rows.filter((row) => row.params && !row.result)
  const savedCount = rows.filter((row) => row.result?.status === 'created').length
  const all = { lifecycle_scope: LIFECYCLE_SCOPE.ALL }
  const clear = () => {
    setFileName('')
    setRows([])
    setError('')
    setDone(false)
  }
  const read = async (file) => {
    if (!file || busy) return
    clear()
    setFileName(file.name)
    active.current?.controller.abort()
    const controller = new AbortController()
    const owner = getToken(AUTH_SCOPE.ADMIN)
    const current = () => !controller.signal.aborted && owner === getToken(AUTH_SCOPE.ADMIN)
    active.current = { controller, current }
    const options = { signal: controller.signal }
    setBusy(true)
    try {
      if (!/\.xlsx$/iu.test(file.name) || file.size > MAX_XLSX_FILE_BYTES) {
        throw new XlsxImportError(
          `请选择不超过 ${MAX_XLSX_FILE_BYTES / 1024 / 1024} MB 的 .xlsx 文件`
        )
      }
      const raw = await readMasterRows(await file.arrayBuffer(), columns)
      if (!current()) return
      const [records, refs] = await Promise.all([
        config.listAll(all, options),
        type === 'product_skus'
          ? listAllProducts(all, options)
          : columns.some(([key]) => key === 'default_unit_id')
            ? listAllUnits({}, options)
            : null,
      ])
      if (current()) {
        setRows(
          previewMasterRows(
            type,
            columns,
            raw,
            records[type],
            refs?.products || refs?.units
          )
        )
      }
    } catch (err) {
      if (current()) {
        setError(
          err instanceof XlsxImportError
            ? err.message
            : getActionErrorMessage(err, '核对导入资料')
        )
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  const save = async () => {
    if (busy || done || !valid.length) return
    const { current, controller } = active.current
    if (!current()) {
      setError('登录状态已变化，请重新选择文件')
      return
    }
    setBusy(true)
    try {
      await createMasterRows(
        valid,
        config.create,
        current,
        (index, result) => {
          setRows((old) =>
            old.map((row) => (row.index === index ? { ...row, result } : row))
          )
        },
        (err) => getActionErrorMessage(err, `新增${label}`, { fallback: '请核对本行资料' })
      )
      if (current()) {
        setDone(true)
        await onSaved()
      }
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false)
        if (!current()) {
          clear()
          setError('登录状态已变化，请刷新列表核对已保存的编号')
        }
      }
    }
  }
  const download = async () => {
    try {
      await downloadBusinessWorkbook(`${label}导入模板`, [
        { name: label, headers, rows: [] },
      ])
    } catch (err) {
      message.error(getActionErrorMessage(err, '下载模板'))
    }
  }
  return (
    <>
      <ToolbarButton
        aria-label="导入 Excel"
        icon={<UploadOutlined />}
        onClick={() => {
          clear()
          setOpen(true)
        }}
      >
        导入 Excel
      </ToolbarButton>
      <BusinessModal
        open={open}
        title={`导入${label} Excel`}
        size="recordDetails"
        destroyOnHidden
        maskClosable={!busy}
        confirmLoading={busy}
        okText={done ? '完成' : `确认新增 ${valid.length} 条`}
        okButtonProps={{ disabled: !done && !valid.length }}
        cancelText="关闭"
        onCancel={() => {
          active.current?.controller.abort()
          setOpen(false)
          clear()
        }}
        onOk={
          done
            ? () => {
                setOpen(false)
                clear()
              }
            : save
        }
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <Space wrap>
            <Button aria-label="下载模板" icon={<DownloadOutlined />} onClick={download}>
              下载模板
            </Button>
            <input
              hidden
              ref={input}
              type="file"
              accept=".xlsx"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                read(file)
              }}
            />
            <Button disabled={busy} onClick={() => input.current?.click()}>
              {fileName ? '重新选择文件' : '选择文件'}
            </Button>
            <Typography.Text>{fileName}</Typography.Text>
          </Space>
          <Typography.Text>
            每次最多 200 条，带 *
            的列必填。编号按文本填写，只新增，不覆盖已有或停用资料。
            {type === 'materials' && '库存类别填写主料、辅料、包材或其他材料。'}
            {type === 'customers' && '付款方式与周期成对填写，0 天有效。'}
            {type === 'product_skus' && '产品编号须对应已启用的产品。'}
            {['materials', 'products'].includes(type) &&
              '单位编号须对应已启用的单位。'}
          </Typography.Text>
          {error && (
            <Typography.Text type="danger" role="alert">
              {error}
            </Typography.Text>
          )}
          {rows.length > 0 && (
            <>
              <Typography.Text role="status">
                {done
                  ? `已新增 ${savedCount} 条，待核对 ${
                      rows.length - savedCount
                    } 条。`
                  : `可新增 ${valid.length} 条，跳过 ${
                      rows.length - valid.length - savedCount
                    } 条。`}
                {done &&
                  savedCount < rows.length &&
                  '请先按编号核对保存结果，再修正原表并重新选择文件。'}
              </Typography.Text>
              <Table
                size="small"
                rowKey="index"
                dataSource={rows}
                pagination={{ pageSize: 10, showSizeChanger: false }}
                scroll={{ x: 330 + columns.length * 160 }}
                columns={[
                  {
                    title: '原表行',
                    dataIndex: 'rowNumber',
                    width: 76,
                    fixed: 'left',
                  },
                  {
                    title: '核对结果',
                    key: 'result',
                    width: 240,
                    render: (_, row) =>
                      row.result?.message || row.issue || (done ? '尚未提交' : '可新增'),
                  },
                  ...headers.map((title, index) => ({
                    title,
                    key: title,
                    width: 160,
                    render: (_, row) => row.values[index] || '—',
                  })),
                ]}
              />
            </>
          )}
        </Space>
      </BusinessModal>
    </>
  )
}
