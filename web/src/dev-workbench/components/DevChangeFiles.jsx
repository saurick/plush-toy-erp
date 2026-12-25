import { useRef, useState } from 'react'
import { Button, Input, Typography } from 'antd'
import { UploadOutlined } from '@ant-design/icons'
import { attachmentSizeHint, attachmentSizeError, attachmentTooLarge } from '../../common/utils/attachmentUpload.mjs'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import BusinessDetailsModal from '@/erp/components/business-list/BusinessDetailsModal.jsx'
import { WorkbenchNotice } from './WorkbenchPattern.jsx'
import {
  CHANGE_FILE_EXTENSIONS, CHANGE_FILE_NOTE_LENGTH, PRODUCT_CHANGE_FILE_API, ProductChangeError, changeFileExtension, changeFileFormats,
} from '../config/devProductCoreChangeRecords.mjs'

const kinds = [
  { value: 'basis', label: '决定依据' },
  { value: 'supplement', label: '补充资料' },
]
const sizeLabel = (bytes) => `${Math.ceil(bytes / 1024)} KiB`

function SavedFile({ file }) {
  const [preview, setPreview] = useState(false)
  const [failed, setFailed] = useState(false)
  const image = file.type.startsWith('image/')
  const url = `${PRODUCT_CHANGE_FILE_API}?id=${file.id}`
  const src = `${url}&preview=1`
  return (
    <div
      className="erp-dev-change-file"
      onKeyDown={(event) => {
        if (preview && event.key === 'Escape') {
          event.stopPropagation()
          setPreview(false)
        }
      }}
    >
      {image && !failed && <img loading="lazy" alt="" src={src} width="48" height="48" onError={() => setFailed(true)} />}
      <div className="erp-dev-change-file-name">
        <div>{file.name} · {sizeLabel(file.size)}</div>
        {file.note && <Typography.Text type="secondary">{file.note}</Typography.Text>}
        {failed && <Typography.Text type="danger">图片无法显示，请尝试下载。</Typography.Text>}
      </div>
      {!failed && (image || file.type === 'application/pdf') && (
        <Button size="small" onClick={() => setPreview(true)}>预览</Button>
      )}
      <a download={file.name} href={url}>下载</a>
      {preview && (
        <BusinessDetailsModal open title={file.name} onClose={() => setPreview(false)}>
          {image
            ? <img className="erp-dev-change-file-preview" alt={file.name} src={src} />
            : <iframe className="erp-dev-change-file-preview" title={file.name} src={src} />}
        </BusinessDetailsModal>
      )}
    </div>
  )
}

export function ChangeFiles({ files = [] }) {
  return files.map((file) => <SavedFile key={file.id} file={file} />)
}

export function ChangeFileGroups({ files = [] }) {
  return kinds.map(({ value, label }) => {
    const group = files.filter((file) => file.kind === value)
    return group.length ? (
      <section key={value}>
        <h3>{label}</h3>
        <ChangeFiles files={group} />
      </section>
    ) : null
  })
}

export function useChangeUploads({ action, record, draft, disabled }) {
  const input = useRef(null)
  const sequence = useRef((draft?.rows || []).reduce((max, row) => Math.max(max, row.key), 0))
  const [rows, setRows] = useState(draft?.rows || [])
  const [removeBasis, setRemoveBasis] = useState(() => (draft?.removeBasis || [])
    .filter((id) => record?.basisFiles?.some((file) => file.id === id)))
  const [issue, setIssue] = useState('')
  const confirmed = action === 'correct' && record.status === 'confirmed'
  const changing = removeBasis.length > 0 || rows.some(({ kind }) => kind === 'basis')

  function add(files) {
    if (disabled || !files.length) return
    const batch = Array.from(files)
    const oversized = batch.find((file) => attachmentTooLarge(file.size))
    if (oversized) {
      setIssue(attachmentSizeError(oversized.name))
      return
    }
    if (batch.some((file) => !file.size || !changeFileExtension(file.name))) {
      setIssue(new ProductChangeError('invalidFile').message)
      return
    }
    setIssue('')
    const added = batch.map((file) => ({
      key: ++sequence.current, file, kind: confirmed ? 'supplement' : 'basis', note: '',
    }))
    setRows([...rows, ...added])
  }

  function patch(index, values) {
    setRows(rows.map((row, position) => index === position ? { ...row, ...values } : row))
  }

  function onPaste(event) {
    if (disabled || !event.clipboardData.files.length) return
    event.preventDefault()
    add(event.clipboardData.files)
  }

  const editor = (
    <>
      {record?.basisFiles?.map((file) => {
        const removed = removeBasis.includes(file.id)
        return (
          <div key={file.id} className="erp-dev-change-file">
            <SavedFile file={file} />
            <Button
              size="small"
              onClick={() => setRemoveBasis(removed
                ? removeBasis.filter((id) => id !== file.id) : [...removeBasis, file.id])}
            >
              {removed ? '撤销移除' : '移出决定依据'}
            </Button>
          </div>
        )
      })}
      <div
        className="erp-dev-change-drop"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => { event.preventDefault(); add(event.dataTransfer.files) }}
      >
        <input
          hidden
          disabled={disabled}
          ref={input}
          type="file"
          multiple
          accept={CHANGE_FILE_EXTENSIONS.join(',')}
          onChange={(event) => { add(event.target.files); event.target.value = '' }}
        />
        <Button icon={<UploadOutlined aria-hidden />} onClick={() => input.current.click()}>选择文件</Button>
        <span>拖到这里或粘贴截图。支持 {changeFileFormats}，{attachmentSizeHint}。</span>
        <Typography.Text type="secondary">只上传脱敏资料，客户原件留在受控存储。文件随表单保存，暂存仅在当前页有效。</Typography.Text>
      </div>
      {issue && <WorkbenchNotice tone="error" title={issue} />}
      {rows.map(({ key, file, kind, note }, index) => (
        <div key={key} className="erp-dev-change-file">
          <span className="erp-dev-change-file-name">{file.name} · {sizeLabel(file.size)}</span>
          <div className="erp-dev-change-file-kind">
            <AppSelect
              aria-label="附件用途"
              options={kinds}
              value={kind}
              allowClear={false /* 不可清空：每份文件须明确用途。 */}
              onChange={(value) => patch(index, { kind: value })}
            />
          </div>
          <div className="erp-dev-change-file-name">
            <Input
              aria-label="附件说明"
              placeholder="说明（可选）"
              maxLength={CHANGE_FILE_NOTE_LENGTH}
              value={note}
              onChange={(event) => patch(index, { note: event.target.value })}
            />
          </div>
          <Button size="small" onClick={() => { setIssue(''); setRows(rows.filter((_, i) => i !== index)) }}>移除</Button>
        </div>
      ))}
      {confirmed && changing && <WorkbenchNotice tone="warning" title="决定依据已变动，保存后将回到待确认。原版本仍可查阅。" />}
    </>
  )
  return {
    editor,
    onPaste,
    rows,
    removeBasis,
    selection() {
      return {
        ...(rows.length ? { uploads: rows.map(({ file, kind, note }) => ({ file, kind, note })) } : {}),
        ...(removeBasis.length ? { removeBasis } : {}),
      }
    },
  }
}
