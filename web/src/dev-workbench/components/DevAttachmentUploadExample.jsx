import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from 'antd'
import { sha256 } from 'js-sha256'
import DevSimulationControls from './DevSimulationControls.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import {
  BusinessAttachmentPanelView,
  createUploadIssueItems,
  UploadCancelledBeforeSend,
} from '@/erp/components/business-list/BusinessAttachmentPanelView.jsx'
import craft from '../../../../scripts/qa/fixtures/plush-products/views/cloud_bear-detail.jpg?inline'
import product from '../../../../scripts/qa/fixtures/plush-products/cloud_bear.jpg?inline'
import material from '@/erp/data/bom-example-images/materials.jpg?inline'

const references = [
  { name: '工艺参考图.jpg', src: craft, type: 'image/jpeg' },
  { name: '产品参考图.jpg', src: product, type: 'image/jpeg' },
  { name: '物料参考图.jpg', src: material, type: 'image/jpeg' },
]

const scenes = [
  { value: 'empty', label: '无附件' },
  { value: 'pending', label: '待上传' },
  { value: 'sending', label: '上传中' },
  { value: 'processing', label: '处理中' },
  { value: 'saved', label: '已上传' },
  { value: 'failed', label: '部分失败' },
  { value: 'unknown', label: '待确认' },
  { value: 'readonly', label: '只读' },
]
const outcomes = [
  { value: 'success', label: '全部成功' },
  { value: 'retry', label: '首个文件失败一次' },
]
const owner = { ownerType: 'bom_header', ownerId: 1 }

const encoder = new TextEncoder()
const textFile = (name) => encoder.encode(`本地演示 · ${name}`)

function sampleFiles() {
  return ['工艺说明', '材料清单'].map((title) => new File(
    [textFile(title)], `${title}.txt`, { type: 'text/plain' }
  ))
}

function sampleItem(name, type, bytes) {
  const file = new File([bytes], name, { type })
  return {
    uid: name,
    file,
    file_name: name,
    file_size: file.size,
    mime_type: type,
    file_digest: sha256(bytes),
    attachment_type: 'evidence',
    upload_status: 'pending',
  }
}

function savedItem(item, id) {
  return {
    id,
    file_name: item.file_name,
    file_size: item.file_size,
    mime_type: item.mime_type,
    content_base64: item.content_base64,
    uploaded_by_display_name: '本地演示',
    created_at: Math.floor(Date.now() / 1000),
  }
}

// 时间只在演示内推进。定格时没有轮询，切换场景或重置由正式队列的中止信号清理。
function createLocalTransport(scene, images) {
  const files = []
  const pending = []
  const [image, ...others] = images
  const text = textFile('工艺说明')
  const instructions = sampleItem('工艺说明.txt', 'text/plain', text)
  const savedImage = savedItem(image, 1)
  const savedText = savedItem({ ...instructions, content_base64: btoa(String.fromCharCode(...text)) }, 2)
  const hold = scene === 'sending' || scene === 'processing'
  if (scene === 'basic') {
    files.push(savedImage, ...others.map((item, index) => savedItem(item, index + 2)))
  }
  if (scene === 'pending') pending.push(image, instructions)
  if (hold || scene === 'play') {
    pending.push(image, instructions, sampleItem('材料清单.txt', 'text/plain', textFile('材料清单')))
  }
  if (['saved', 'readonly'].includes(scene)) files.push(savedImage, savedText)
  if (scene === 'failed' || scene === 'unknown') {
    files.push(savedImage)
    const error = scene === 'unknown' ? { isNetworkError: true } : new Error('演示文件未保存')
    pending.push(...createUploadIssueItems([{ item: instructions, error }], owner.ownerId))
  }

  let paused = hold
  let resume
  let firstRead = true
  let nextId = Math.max(3, files.length + 1)
  let failure = scene === 'empty' || scene === 'basic'
  let initialStep = scene === 'sending' ? 6 : scene === 'processing' ? 10 : 0
  function wait(signal, ms) {
    return new Promise((resolve, reject) => {
      let timer
      const clear = () => {
        clearTimeout(timer)
        resume = undefined
        signal.removeEventListener('abort', cancel)
      }
      const cancel = () => {
        clear()
        reject(new UploadCancelledBeforeSend())
      }
      const advance = () => {
        if (paused) resume = advance
        else {
          clear()
          resolve()
        }
      }
      if (signal.aborted) return cancel()
      signal.addEventListener('abort', cancel, { once: true })
      if (paused) resume = advance
      else timer = setTimeout(advance, ms)
    })
  }
  return {
    initialPendingAttachments: pending,
    setPaused(value) {
      paused = value
      if (!paused) resume?.()
    },
    get failure() { return failure },
    get paused() { return paused },
    setFailure(value) { failure = value },
    async listBusinessAttachments() {
      // 首次列表模拟回执丢失，手动核对时才看见服务端保留的文件。
      if (scene === 'unknown' && !firstRead && !files.includes(savedText)) files.push(savedText)
      firstRead = false
      return [...files]
    },
    async downloadBusinessAttachment({ id }) {
      return files.find((item) => item.id === id)
    },
    async uploadBusinessAttachment(file, { signal, onUploadProgress }) {
      if (hold && files.length === 0) {
        files.push(savedImage)
        return savedImage
      }
      const start = initialStep
      initialStep = 0
      onUploadProgress(start / 10)
      try {
        for (let step = start + 1; step <= 10; step += 1) {
          await wait(signal, 180)
          onUploadProgress(step / 10)
        }
        await wait(signal, 950)
      } finally {
        if (signal.aborted) paused = false
      }
      if (failure) {
        failure = false
        throw new Error('演示文件未保存，请重试')
      }
      const saved = savedItem(file, nextId++)
      files.push(saved)
      return saved
    },
  }
}

function startScene(scene, revision, images) {
  return {
    scene,
    transport: createLocalTransport(scene, images),
    revision,
  }
}

export default function DevAttachmentUploadExample({ simulating }) {
  const files = useMemo(() => references.map(({ name, src, type }) => {
    const content = src.split(',')[1]
    const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0))
    return { ...sampleItem(name, type, bytes), content_base64: content }
  }), [])
  const [selected, setSelected] = useState(() => startScene(simulating ? 'empty' : 'basic', 0, files))
  const { scene, transport, revision } = selected
  const panel = useRef(null)
  const [status, setStatus] = useState({})
  const onSelect = (value) => setSelected(startScene(value, revision + 1, files))

  useEffect(() => {
    if (!['sending', 'processing', 'play'].includes(scene)) return undefined
    // 在当前面板就绪后交给正式队列。切换场景和重置都会卸载上一批。
    const timer = setTimeout(() => panel.current?.flushPendingAttachments(), 0)
    return () => clearTimeout(timer)
  }, [scene, revision])

  const { paused } = transport
  const readonly = scene === 'readonly'
  const current = readonly ? 'readonly'
    : status.currentPhase === 'processing' ? 'processing'
    : status.currentPhase ? 'sending'
    : status.hasUnconfirmed ? 'unknown'
    : status.hasFailed ? 'failed'
    : status.pendingCount ? 'pending'
    : status.savedCount ? 'saved' : 'empty'
  const live = current === 'sending' || current === 'processing'
  return (
    <div className="erp-control-example-stack">
      {simulating && (
        <DevSimulationControls
          options={scenes}
          value={current}
          onChange={onSelect}
          playing={live}
          paused={live && paused}
          onPlay={readonly ? undefined : () => {
            if (!live) {
              if (current === 'pending') panel.current?.flushPendingAttachments()
              else onSelect('play')
              return
            }
            transport.setPaused(!paused)
            setSelected({ ...selected })
          }}
        />
      )}
      <span className="erp-business-inline-note">
        {current === 'unknown'
          ? '点「重新核对」查看已收到的文件。核对无误后，移除待确认项。'
          : simulating ? '仅本地演示，切换状态或重置会清空文件。' : '内置参考图均为虚构样例。仅在本地试传，重置后恢复示例文件。'}
      </span>
      <BusinessAttachmentPanelView
        key={revision}
        ref={panel}
        transport={transport}
        {...owner}
        title="BOM 附件"
        variant="inline"
        compact
        canUpload={!readonly}
        canWithdraw={false}
        onStateChange={setStatus}
        renderSelectionActions={({ disabled, selectFiles }) => (
          <Button data-sample-part="upload-add" disabled={disabled} onClick={() => selectFiles(sampleFiles())}>加入示例文件</Button>
        )}
      />
      {!readonly && !live && (
        <div className="erp-control-example-row" data-sample-part="upload-mode">
          <strong>下次上传</strong>
          <Segmented
            aria-label="模拟上传结果"
            options={outcomes}
            value={transport.failure ? 'retry' : 'success'}
            disabled={status.busy}
            onChange={(value) => {
              transport.setFailure(value === 'retry')
              setSelected({ ...selected })
            }}
          />
        </div>
      )}
    </div>
  )
}
