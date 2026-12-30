import {
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  Alert,
  Button,
  Input,
  List,
  Progress,
  Space,
  Spin,
  Tag,
  Tooltip,
  Typography,
} from 'antd'
import {
  CameraOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EyeOutlined,
  PaperClipOutlined,
  PlusOutlined,
  RedoOutlined,
  StopOutlined,
  UploadOutlined,
} from '@ant-design/icons'
import { recordActionIcons } from './recordActionIcons.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { attachmentSizeHint, attachmentSizeError, attachmentTooLarge } from '../../../common/utils/attachmentUpload.mjs'
import { AttachmentPolicy } from '../../../common/consts/attachments.generated.mjs'
import BusinessModal from '@/erp/components/business-list/BusinessModal.jsx'
import { BusinessHelpLabel } from '../help/BusinessContextHelp.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import BusinessAttachmentThumbnail from './BusinessAttachmentThumbnail.jsx'
import BusinessFormSection from './BusinessFormSection.jsx'

import { getActionErrorMessage } from '@/common/utils/errorMessage'
import BusinessImage from '../media/BusinessImage.jsx'
import { message } from '@/common/utils/antdApp'
import {
  isBusinessAttachmentWithdrawn,
  normalizeBusinessAttachmentWithdrawalReason,
  resolveBusinessAttachmentAuditMeta,
  resolveBusinessAttachmentWithdrawalMeta,
} from '../../utils/businessAttachmentPresentation.mjs'
import {
  createAttachmentUploadQueue,
  settleBusinessAttachmentBatchUpload,
} from '../../utils/businessAttachmentBatchUpload.mjs'
import {
  BUSINESS_ATTACHMENT_PHOTO_ACCEPT,
  fingerprintBusinessAttachmentFile,
} from '../../utils/businessAttachmentFiles.mjs'
import {
  isBusinessAttachmentImage,
  mergeBusinessAttachmentSelection,
  resolveBusinessAttachmentPanelState,
  selectBusinessAttachmentUploadItems,
} from '../../utils/businessAttachmentPanelState.mjs'
import { PRINT_APPENDIX_ATTACHMENT_TYPE } from '../../utils/businessAttachmentPrintAppendix.mjs'
import { isMutationResultUnknown } from '../../utils/sourceDocumentMutation.mjs'
import { BusinessFormDraftContext, BusinessFormPendingAttachmentsContext } from './BusinessFormPageContext.js'

const ACCEPTED_ATTACHMENT_MIME_TYPES = new Set(
  Object.values(AttachmentPolicy.fileTypes).flat()
)
const ACCEPTED_ATTACHMENT_EXTENSIONS = Object.keys(AttachmentPolicy.fileTypes)
const ATTACHMENT_EXTENSION_MIME_TYPES = new Map(
  Object.entries(AttachmentPolicy.fileTypes).map(([extension, types]) => [extension, types[0]])
)

const PREVIEWABLE_ATTACHMENT_MIME_TYPES = new Set([
  'application/pdf',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
])

const ACCEPTED_ATTACHMENT_TYPES = [
  ...ACCEPTED_ATTACHMENT_MIME_TYPES,
  ...ACCEPTED_ATTACHMENT_EXTENSIONS,
].join(',')

const PRINT_APPENDIX_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
])
const PRINT_APPENDIX_ACCEPT = [...PRINT_APPENDIX_MIME_TYPES].join(',')

let pendingAttachmentID = 0
let attachmentPanelMessageID = 0

function createPendingAttachmentID() {
  pendingAttachmentID += 1
  return `pending-${Date.now()}-${pendingAttachmentID}`
}

function createAttachmentPanelMessageKey() {
  attachmentPanelMessageID += 1
  return `business-attachment-panel-${attachmentPanelMessageID}`
}

export class UploadCancelledBeforeSend extends Error {}

function readFileAsBase64(file, signal) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    const cancel = () => reader.abort()
    signal.addEventListener('abort', cancel, { once: true })
    reader.onloadend = () => signal.removeEventListener('abort', cancel)
    reader.onabort = () => reject(new UploadCancelledBeforeSend())
    reader.onload = () => {
      const value = String(reader.result || '')
      resolve(value.slice(value.indexOf(',') + 1))
    }
    reader.onerror = () => reject(new Error('read file failed'))
    reader.readAsDataURL(file)
  })
}

function formatFileSize(bytes) {
  const size = Number(bytes || 0)
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

function inferMimeType(file) {
  const name = String(file?.name || '').toLowerCase()
  const matchedExtension = ACCEPTED_ATTACHMENT_EXTENSIONS.find((extension) =>
    name.endsWith(extension)
  )
  const extensionMimeType =
    ATTACHMENT_EXTENSION_MIME_TYPES.get(matchedExtension)
  const fileMimeType = String(file?.type || '').toLowerCase()
  if (
    matchedExtension === '.zip' &&
    fileMimeType === 'application/x-zip-compressed'
  ) {
    return fileMimeType
  }
  if (extensionMimeType) {
    return extensionMimeType
  }
  return fileMimeType || extensionMimeType || 'application/octet-stream'
}

function base64ToBlob(attachment) {
  const binary = atob(String(attachment?.content_base64 || ''))
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return new Blob([bytes], {
    type: attachment?.mime_type || 'application/octet-stream',
  })
}

function createAttachmentObjectURL(attachment) {
  return URL.createObjectURL(attachment.file || base64ToBlob(attachment))
}

function downloadBlob(attachment) {
  const url = createAttachmentObjectURL(attachment)
  const link = document.createElement('a')
  link.href = url
  link.download = attachment?.file_name || 'attachment'
  link.click()
  URL.revokeObjectURL(url)
}

function isPreviewableAttachment(item) {
  const mimeType = String(item?.mime_type || '').toLowerCase()
  return PREVIEWABLE_ATTACHMENT_MIME_TYPES.has(mimeType)
}

export function createUploadIssueItems(failed, targetOwnerId) {
  return failed.map(({ item, error }) => {
    const resultUnconfirmed = isMutationResultUnknown(error)
    return {
      ...item,
      upload_status: resultUnconfirmed ? 'unconfirmed' : 'failed',
      cancelled: error instanceof UploadCancelledBeforeSend,
      upload_error: resultUnconfirmed
        ? error.isAbortError
          ? '已停止传输，请核对服务端是否收到附件，避免重复上传。'
          : '请核对列表中的已上传文件，避免重复上传。'
        : error instanceof UploadCancelledBeforeSend
          ? '已取消，可从头重新上传。'
          : getActionErrorMessage(error, '上传该附件'),
      retry_owner_id: targetOwnerId,
    }
  })
}

function createBatchRetryState({
  targetOwnerId,
  totalCount,
  succeededCount,
  issueItems,
}) {
  return {
    targetOwnerId,
    totalCount,
    succeededCount,
    retryableItems: issueItems.filter(
      (item) => item.upload_status === 'failed'
    ),
    unconfirmedItems: issueItems.filter(
      (item) => item.upload_status === 'unconfirmed'
    ),
  }
}

function SavedAttachmentAuditMeta({ item }) {
  const { uploaderLabel, uploadedAtLabel } =
    resolveBusinessAttachmentAuditMeta(item)
  const {
    withdrawn,
    withdrawerLabel,
    withdrawnAtLabel,
    withdrawalReasonLabel,
  } = resolveBusinessAttachmentWithdrawalMeta(item)

  return (
    <>
      <BusinessHelpLabel
        label="上传记录"
        description={`${uploaderLabel}；${uploadedAtLabel}${withdrawn ? `；${withdrawerLabel}；${withdrawnAtLabel}` : ''}`}
      />
      {withdrawn ? (
        <>
          <Tag color="error">已撤销</Tag>
          <Typography.Text
            type="secondary"
            title={withdrawalReasonLabel}
            style={{ overflowWrap: 'anywhere' }}
          >
            {withdrawalReasonLabel}
          </Typography.Text>
        </>
      ) : null}
    </>
  )
}

// 列表、传输和图片读取必须使用同一数据源。传输由外层绑定，面板不回退到其它数据源。
export const BusinessAttachmentPanelView = forwardRef(
  (
    {
      transport,
      renderSelectionActions,
      ownerType,
      ownerId,
      ownerVersion,
      title = '业务附件',
      description = '上传合同、图片、单据或确认资料；附件仅作为业务证据，不改变对应业务状态。',
      attachmentType = 'evidence',
      slotKey,
      canUpload = true,
      canWithdraw = false,
      className = '',
      variant = 'section',
      compact = false,
      savedNotice,
      imagesOnly = false,
      allowPendingAttachmentsWithoutOwner = true,
      uploadWithForm = false,
      enablePrintAppendixUpload = false,
      missingOwnerDescription,
      missingOwnerEmptyText,
      onStateChange,
      onClose,
    },
    ref
  ) => {
    const {
      listBusinessAttachments,
      uploadBusinessAttachment,
      downloadBusinessAttachment,
      withdrawBusinessAttachment,
    } = transport
    const sectionId = useId()
    const inputRef = useRef(null)
    const photoInputRef = useRef(null)
    const cameraInputRef = useRef(null)
    const printAppendixInputRef = useRef(null)
    const withdrawalReasonRef = useRef(null)
    // 初始队列只在挂载时读取。之后的选择、移除和重试统一由面板维护。
    const [pendingAttachments, setPendingAttachments] = useState(
      () => transport.initialPendingAttachments ?? []
    )
    const pendingAttachmentsRef = useRef(pendingAttachments)
    const uploadBusyRef = useRef(false)
    const queueRef = useRef(null)
    const batchRetryResolveRef = useRef(null)
    const listRequestRef = useRef(0)
    const previousOwnerRef = useRef({
      ownerType,
      ownerId: Number(ownerId || 0),
    })
    const scope = `${ownerType}:${Number(ownerId || 0)}`
    const scopeRef = useRef(scope)
    const [attachments, setAttachments] = useState([])
    const formOpen = useContext(BusinessFormDraftContext)?.open ?? true
    const reportPendingAttachments = useContext(
      BusinessFormPendingAttachmentsContext
    )
    const [batchRetryState, setBatchRetryState] = useState(null)
    const [uploadMessageKey] = useState(createAttachmentPanelMessageKey)
    const [loading, setLoading] = useState(false)
    const [uploading, setUploading] = useState(false)
    const [preparing, setPreparing] = useState(false)
    const [loadError, setLoadError] = useState(null)
    const [category, setCategory] = useState('all')
    const [dragging, setDragging] = useState(false)
    const [uploadProgress, setUploadProgress] = useState(null)
    const [previewing, setPreviewing] = useState(false)
    const [previewAttachment, setPreviewAttachment] = useState(null)
    const [withdrawalTarget, setWithdrawalTarget] = useState(null)
    const [withdrawalReason, setWithdrawalReason] = useState('')
    const [withdrawing, setWithdrawing] = useState(false)
    useEffect(() => {
      reportPendingAttachments?.(
        pendingAttachments.length,
        uploading || preparing || withdrawing
      )
      return () => reportPendingAttachments?.(0, false)
    }, [
      pendingAttachments.length,
      preparing,
      reportPendingAttachments,
      uploading,
      withdrawing,
    ])

    const {
      normalizedOwnerId,
      missingOwner,
      canQueuePending,
      uploadDisabled,
      panelDescription,
      emptyDescription,
      uploadButtonText,
    } = resolveBusinessAttachmentPanelState({
      ownerType,
      ownerId,
      canUpload,
      uploading: uploading || preparing,
      description,
      allowPendingAttachmentsWithoutOwner,
      missingOwnerDescription,
      missingOwnerEmptyText,
    })

    const sectioned = variant === 'section' && !compact
    const containerClassName = useMemo(
      () =>
        [
          'business-attachment-panel',
          sectioned ? 'business-attachment-panel--section' : '',
          variant === 'inline' ? 'business-attachment-panel--inline' : '',
          variant === 'manager' ? 'business-attachment-panel--manager' : '',
          compact ? 'business-attachment-panel--compact' : '',
          className,
        ]
          .filter(Boolean)
          .join(' '),
      [className, compact, sectioned, variant]
    )
    const listItems = useMemo(
      () => [
        ...attachments.map((item) => ({ ...item, __kind: 'saved' })),
        ...pendingAttachments.map((item) => ({ ...item, __kind: 'pending' })),
      ],
      [attachments, pendingAttachments]
    )
    const retryablePendingAttachments = useMemo(
      () =>
        selectBusinessAttachmentUploadItems(pendingAttachments, {
          retryOnly: true,
        }),
      [pendingAttachments]
    )
    const blockedCount = pendingAttachments.filter(
      (item) => item.upload_status === 'unconfirmed'
    ).length
    const issueCount = blockedCount + retryablePendingAttachments.length
    const currentPhase = uploadProgress?.rows.get(uploadProgress.active)?.phase
    const hasUnconfirmed = blockedCount > 0
    const hasFailed = retryablePendingAttachments.length > 0
    useEffect(() => {
      onStateChange?.({
        busy: uploading || preparing || withdrawing,
        pendingCount: pendingAttachments.length,
        savedCount: attachments.length,
        currentPhase,
        hasUnconfirmed,
        hasFailed,
      })
    }, [
      attachments.length,
      currentPhase,
      hasUnconfirmed,
      hasFailed,
      onStateChange,
      pendingAttachments.length,
      preparing,
      uploading,
      withdrawing,
    ])

    const queuedAttachments = pendingAttachments.filter(
      (item) => !item.upload_status || item.upload_status === 'pending'
    )
    const visibleItems = listItems.filter((item) => {
      if (imagesOnly) return isBusinessAttachmentImage(item) && !isBusinessAttachmentWithdrawn(item)
      return category === 'all' || (category === 'image') === isBusinessAttachmentImage(item)
    })
    const categoryOptions = [
      { value: 'all', label: '全部', count: listItems.length },
      {
        value: 'image',
        label: '图片',
        count: listItems.filter(isBusinessAttachmentImage).length,
      },
      {
        value: 'file',
        label: '文件',
        count: listItems.filter((item) => !isBusinessAttachmentImage(item)).length,
      },
    ]
    const batchIssueItems = useMemo(
      () => [
        ...(batchRetryState?.retryableItems || []),
        ...(batchRetryState?.unconfirmedItems || []),
      ],
      [batchRetryState]
    )

    useEffect(() => {
      pendingAttachmentsRef.current = pendingAttachments
    }, [pendingAttachments])

    useEffect(
      () => () => {
        if (previewAttachment?.url) {
          URL.revokeObjectURL(previewAttachment.url)
        }
      },
      [previewAttachment]
    )

    useEffect(
      () => () => {
        queueRef.current?.dispose()
        const resolve = batchRetryResolveRef.current
        batchRetryResolveRef.current = null
        resolve?.(false)
      },
      []
    )

    const reload = useCallback(
      async (nextOwnerId = normalizedOwnerId) => {
        const request = ++listRequestRef.current
        const requestScope = scopeRef.current
        const targetOwnerId = Number(nextOwnerId || 0)
        if (!ownerType || targetOwnerId <= 0) {
          setAttachments([])
          setLoading(false)
          setLoadError(null)
          return
        }
        setLoading(true)
        setLoadError(null)
        try {
          const nextItems = await listBusinessAttachments({
            owner_type: ownerType,
            owner_id: targetOwnerId,
          })
          if (
            request === listRequestRef.current &&
            requestScope === scopeRef.current
          ) {
            setAttachments(Array.isArray(nextItems) ? nextItems : [])
          }
        } catch (error) {
          if (
            request === listRequestRef.current &&
            requestScope === scopeRef.current
          ) {
            setLoadError({
              ownerId: targetOwnerId,
              message: getActionErrorMessage(error, '加载业务附件'),
            })
          }
        } finally {
          if (
            request === listRequestRef.current &&
            requestScope === scopeRef.current
          ) {
            setLoading(false)
          }
        }
      },
      [listBusinessAttachments, normalizedOwnerId, ownerType]
    )

    const uploadPreparedAttachment = useCallback(
      async (item, targetOwnerId, options) => {
        const content = await readFileAsBase64(item.file, options.signal)
        if (options.signal.aborted) throw new UploadCancelledBeforeSend()
        options.onUploadProgress(null)
        return uploadBusinessAttachment(
          {
            owner_type: ownerType,
            owner_id: targetOwnerId,
            attachment_type: item.attachment_type || attachmentType,
            slot_key: slotKey,
            file_name: item.file_name,
            mime_type: item.mime_type,
            file_size: item.file_size,
            content_base64: content,
            ...(ownerType === 'workflow_task'
              ? { expected_version: Number(ownerVersion || 0) }
              : {}),
          },
          options
        )
      },
      [attachmentType, ownerType, ownerVersion, slotKey, uploadBusinessAttachment]
    )

    const replacePendingUploadItems = useCallback(
      (attemptedItems, issueItems) => {
        const attemptedUIDs = new Set(
          attemptedItems.map((item) => String(item.uid || ''))
        )
        setPendingAttachments((current) => {
          const next = [
            ...current.filter(
              (item) => !attemptedUIDs.has(String(item.uid || ''))
            ),
            ...issueItems,
          ]
          pendingAttachmentsRef.current = next
          return next
        })
      },
      []
    )

    const settlePreparedAttachments = useCallback(
      async (items, targetOwnerId) => {
        const queue = createAttachmentUploadQueue(items, setUploadProgress, {
          ownerType,
          ownerId: targetOwnerId,
        })
        queueRef.current = queue
        setCategory('all')
        try {
          const result = await settleBusinessAttachmentBatchUpload(
            items,
            (item, options) =>
              uploadPreparedAttachment(item, targetOwnerId, options),
            queue
          )
          if (queue.disposed) return null
          const issueItems = createUploadIssueItems(
            result.failed,
            targetOwnerId
          )
          replacePendingUploadItems(items, issueItems)
          setUploadProgress(null)
          if (
            result.succeeded.length ||
            issueItems.some((item) => item.upload_status === 'unconfirmed')
          ) {
            await reload(targetOwnerId)
          }
          return queue.disposed ? null : { ...result, issueItems }
        } finally {
          queueRef.current = null
          setUploadProgress(null)
        }
      },
      [ownerType, uploadPreparedAttachment, reload, replacePendingUploadItems]
    )

    const resolveBatchRetryDecision = useCallback((value) => {
      const resolve = batchRetryResolveRef.current
      batchRetryResolveRef.current = null
      setBatchRetryState(null)
      resolve?.(value)
    }, [])

    const clearPendingAttachments = useCallback(() => {
      queueRef.current?.dispose()
      pendingAttachmentsRef.current = []
      setPendingAttachments([])
      resolveBatchRetryDecision(false)
    }, [resolveBatchRetryDecision])

    useEffect(() => {
      const queue = queueRef.current
      if (
        queue &&
        (!formOpen ||
          queue.ownerType !== ownerType ||
          (normalizedOwnerId && queue.ownerId !== normalizedOwnerId))
      ) {
        queue.dispose()
      }
      // 编辑页关闭后仍挂载，再次打开同一条记录也要读取最新附件。
      if (!formOpen) return undefined
      scopeRef.current = scope
      const previous = previousOwnerRef.current
      if (
        previous.ownerType !== ownerType ||
        (previous.ownerId > 0 && previous.ownerId !== normalizedOwnerId)
      ) {
        clearPendingAttachments()
        setCategory('all')
        setPreviewAttachment(null)
        setWithdrawalTarget(null)
      }
      previousOwnerRef.current = { ownerType, ownerId: normalizedOwnerId }
      setAttachments([])
      reload()
      return () => {
        listRequestRef.current += 1
        scopeRef.current = ''
      }
    }, [
      clearPendingAttachments,
      formOpen,
      normalizedOwnerId,
      ownerType,
      reload,
      scope,
    ])

    const waitForBatchRetryDecision = useCallback((nextState) => {
      const previousResolve = batchRetryResolveRef.current
      batchRetryResolveRef.current = null
      previousResolve?.(false)
      setBatchRetryState(nextState)
      return new Promise((resolve) => {
        batchRetryResolveRef.current = resolve
      })
    }, [])

    useImperativeHandle(
      ref,
      () => ({
        clearPendingAttachments,
        hasPendingAttachments: () => pendingAttachmentsRef.current.length > 0,
        async flushPendingAttachments(nextOwnerId = normalizedOwnerId) {
          if (uploadBusyRef.current || uploading || preparing) return false
          const targetOwnerId = Number(nextOwnerId || 0)
          const allItems = pendingAttachmentsRef.current
          if (allItems.length <= 0) return true
          if (!canUpload) return false
          const items = selectBusinessAttachmentUploadItems(allItems)
          const deferredItems = allItems.filter(
            (item) => item.cancelled || item.upload_status === 'unconfirmed'
          )
          if (!ownerType || targetOwnerId <= 0) {
            message.warning('业务记录保存后才能绑定附件')
            return false
          }
          message.destroy(uploadMessageKey)
          uploadBusyRef.current = true
          setUploading(true)
          let result
          let issueItems = []
          try {
            result = await settlePreparedAttachments(items, targetOwnerId)
            if (!result) return false
            issueItems = result.issueItems
          } finally {
            uploadBusyRef.current = false
            setUploading(false)
          }

          if (result.failed.length <= 0 && deferredItems.length <= 0) {
            return true
          }

          return waitForBatchRetryDecision(
            createBatchRetryState({
              targetOwnerId,
              totalCount:
                result.succeeded.length +
                issueItems.length +
                deferredItems.length,
              succeededCount: result.succeeded.length,
              issueItems: [...deferredItems, ...issueItems],
            })
          )
        },
      }),
      [
        clearPendingAttachments,
        canUpload,
        normalizedOwnerId,
        ownerType,
        settlePreparedAttachments,
        uploadMessageKey,
        waitForBatchRetryDecision,
        preparing,
        uploading,
      ]
    )

    async function handleFileChange(
      event,
      requestedAttachmentType = attachmentType
    ) {
      const files = Array.from(event.target.files || [])
      event.target.value = ''
      await prepareFiles(files, requestedAttachmentType)
    }

    async function prepareFiles(
      files,
      requestedAttachmentType = attachmentType
    ) {
      if (uploadBusyRef.current || uploadDisabled || preparing) return
      if (files.length <= 0) return
      const selectionScope = scopeRef.current

      const validFiles = []
      for (const file of files) {
        const mimeType = inferMimeType(file)
        if (String(file.type || '').startsWith('video/')) {
          message.warning(`${file.name} 格式暂不支持，请选择照片或文件`)
        } else if (attachmentTooLarge(file.size)) {
          message.warning(attachmentSizeError(file.name))
        } else if (
          requestedAttachmentType === PRINT_APPENDIX_ATTACHMENT_TYPE &&
          !PRINT_APPENDIX_MIME_TYPES.has(mimeType)
        ) {
          message.warning(
            `${file.name} 不是可打印的合同附图，请选择 PNG、JPEG、WEBP 或 GIF`
          )
        } else if (!ACCEPTED_ATTACHMENT_MIME_TYPES.has(mimeType)) {
          message.warning(`${file.name} 格式暂不支持，请转换后再上传`)
        } else {
          validFiles.push(file)
        }
      }
      if (validFiles.length <= 0) {
        return
      }

      message.destroy(uploadMessageKey)
      uploadBusyRef.current = true
      setPreparing(true)
      try {
        const preparedItems = []
        for (const file of validFiles) {
          try {
            const digest = await fingerprintBusinessAttachmentFile(file)
            if (selectionScope !== scopeRef.current) return
            preparedItems.push({
              uid: createPendingAttachmentID(),
              file_name: file.name,
              mime_type: inferMimeType(file),
              file_size: file.size,
              file,
              file_digest: digest,
              attachment_type: requestedAttachmentType,
              upload_status: 'pending',
            })
          } catch {
            if (selectionScope === scopeRef.current) {
              message.error(`${file.name} 读取失败，请重新选择`)
            }
          }
        }
        if (selectionScope !== scopeRef.current || preparedItems.length <= 0) {
          return
        }
        const { items, duplicates } = mergeBusinessAttachmentSelection(
          pendingAttachmentsRef.current,
          preparedItems
        )
        pendingAttachmentsRef.current = items
        setPendingAttachments(items)
        if (duplicates.length > 0) {
          message.info({
            key: uploadMessageKey,
            content: `已跳过 ${duplicates.length} 个重复文件`,
          })
        }
        setCategory('all')
      } finally {
        uploadBusyRef.current = false
        setPreparing(false)
      }
    }

    async function handleUploadQueuedAttachments() {
      if (
        uploadBusyRef.current ||
        uploading ||
        preparing ||
        missingOwner ||
        !canUpload
      ) {
        return
      }
      const preparedItems = pendingAttachmentsRef.current.filter(
        (item) => !item.upload_status || item.upload_status === 'pending'
      )
      if (!preparedItems.length) return
      message.destroy(uploadMessageKey)
      uploadBusyRef.current = true
      setUploading(true)
      try {
        const result = await settlePreparedAttachments(
          preparedItems,
          normalizedOwnerId
        )
        if (!result) return
        const { issueItems } = result
        if (issueItems.length > 0) {
          setBatchRetryState(
            createBatchRetryState({
              targetOwnerId: normalizedOwnerId,
              totalCount: result.succeeded.length + issueItems.length,
              succeededCount: result.succeeded.length,
              issueItems,
            })
          )
          return
        }
        message.success({
          key: uploadMessageKey,
          content:
            result.succeeded.length > 1
              ? `${result.succeeded.length} 个附件已上传`
              : '附件已上传',
        })
      } catch (error) {
        message.error(getActionErrorMessage(error, '上传业务附件'))
      } finally {
        uploadBusyRef.current = false
        setUploading(false)
      }
    }

    const handleBatchRetry = useCallback(async () => {
      const current = batchRetryState
      if (
        uploadBusyRef.current ||
        !canUpload ||
        !current ||
        current.retryableItems.length <= 0
      ) {
        return
      }

      uploadBusyRef.current = true
      setUploading(true)
      let result
      let issueItems = []
      try {
        result = await settlePreparedAttachments(
          current.retryableItems,
          current.targetOwnerId
        )
        if (!result) return
        issueItems = result.issueItems
      } finally {
        uploadBusyRef.current = false
        setUploading(false)
      }

      const nextIssueItems = [...current.unconfirmedItems, ...issueItems]
      const nextSucceededCount =
        current.succeededCount + result.succeeded.length
      if (nextIssueItems.length <= 0) {
        if (!batchRetryResolveRef.current) {
          message.success({
            key: uploadMessageKey,
            content:
              nextSucceededCount > 1
                ? `${nextSucceededCount} 个附件均已上传`
                : '附件已上传',
          })
        }
        resolveBatchRetryDecision(true)
        return
      }

      setBatchRetryState(
        createBatchRetryState({
          targetOwnerId: current.targetOwnerId,
          totalCount: nextSucceededCount + nextIssueItems.length,
          succeededCount: nextSucceededCount,
          issueItems: nextIssueItems,
        })
      )
    }, [
      batchRetryState,
      canUpload,
      resolveBatchRetryDecision,
      settlePreparedAttachments,
      uploadMessageKey,
    ])

    const handleDeferBatchRetry = useCallback(() => {
      const waitingForSavedRecord = Boolean(batchRetryResolveRef.current)
      if ((batchRetryState?.unconfirmedItems || []).length > 0) {
        message.warning({
          key: uploadMessageKey,
          content: '请先核对已上传文件，确认未上传后再重新选择',
        })
      } else if (waitingForSavedRecord) {
        message.info({
          key: uploadMessageKey,
          content: '业务记录已保存，失败附件尚未绑定，请稍后重新处理',
        })
      } else {
        message.info({
          key: uploadMessageKey,
          content: '失败附件已保留在当前列表，可稍后重试',
        })
      }
      resolveBatchRetryDecision(false)
    }, [batchRetryState, resolveBatchRetryDecision, uploadMessageKey])

    async function handleRetryPendingAttachments(items) {
      if (uploadBusyRef.current || uploading || preparing || !canUpload) return
      const retryItems = selectBusinessAttachmentUploadItems(items, {
        retryOnly: true,
      })
      if (retryItems.length <= 0) return
      const targetOwnerId = Number(
        retryItems[0]?.retry_owner_id || normalizedOwnerId || 0
      )
      const hasMixedOwner = retryItems.some(
        (item) => Number(item.retry_owner_id || targetOwnerId) !== targetOwnerId
      )
      if (
        !ownerType ||
        targetOwnerId <= 0 ||
        hasMixedOwner ||
        targetOwnerId !== normalizedOwnerId
      ) {
        message.warning('当前业务记录已切换，请重新选择需要上传的附件')
        return
      }

      uploadBusyRef.current = true
      setUploading(true)
      let result
      try {
        result = await settlePreparedAttachments(retryItems, targetOwnerId)
        if (!result) return
      } finally {
        uploadBusyRef.current = false
        setUploading(false)
      }

      if (result.failed.length <= 0) {
        message.success({
          key: uploadMessageKey,
          content:
            result.succeeded.length > 1
              ? `${result.succeeded.length} 个失败附件已重新上传`
              : '附件已重新上传',
        })
        return
      }
      message.warning({
        key: uploadMessageKey,
        content:
          result.succeeded.length > 0
            ? `本次成功 ${result.succeeded.length} 个，仍有 ${result.failed.length} 个未完成`
            : `${result.failed.length} 个附件仍未完成，请查看逐项结果`,
      })
    }

    async function handleDownload(item) {
      try {
        const attachment = await downloadBusinessAttachment({ id: item.id })
        if (!attachment?.content_base64) {
          message.warning('附件内容为空，无法下载')
          return
        }
        downloadBlob(attachment)
      } catch (error) {
        message.error(getActionErrorMessage(error, '下载业务附件'))
      }
    }

    async function handlePreview(item) {
      if (!isPreviewableAttachment(item)) {
        message.info('当前附件类型请下载后查看')
        return
      }

      setPreviewing(true)
      const previewScope = scopeRef.current
      try {
        const attachment =
          item.__kind === 'pending'
            ? item
            : await downloadBusinessAttachment({ id: item.id })
        if (previewScope !== scopeRef.current) return
        if (!attachment?.file && !attachment?.content_base64) {
          message.warning('附件内容为空，无法预览')
          return
        }
        const nextPreview = {
          file_name: attachment.file_name || item.file_name || '附件预览',
          mime_type: attachment.mime_type || item.mime_type || '',
          url: createAttachmentObjectURL(attachment),
        }
        setPreviewAttachment((current) => {
          if (current?.url) {
            URL.revokeObjectURL(current.url)
          }
          return nextPreview
        })
      } catch (error) {
        if (previewScope === scopeRef.current) {
          message.error(getActionErrorMessage(error, '预览业务附件'))
        }
      } finally {
        setPreviewing(false)
      }
    }

    function handleRemovePending(item) {
      if (uploadBusyRef.current || uploading || preparing) {
        if (!queueRef.current?.remove(item.uid)) return
      }
      setCategory('all')
      setPendingAttachments((current) => {
        const next = current.filter((entry) => entry.uid !== item.uid)
        pendingAttachmentsRef.current = next
        return next
      })
    }

    function openWithdrawal(item) {
      setWithdrawalTarget(item)
      setWithdrawalReason('')
    }

    const closeWithdrawal = useCallback(() => {
      if (withdrawing) return
      setWithdrawalTarget(null)
      setWithdrawalReason('')
    }, [withdrawing])

    const handleConfirmWithdrawal = useCallback(async () => {
      const normalized =
        normalizeBusinessAttachmentWithdrawalReason(withdrawalReason)
      if (!normalized.valid) {
        message.warning(
          normalized.length <= 0
            ? '请填写撤销原因'
            : '撤销原因最多填写 255 个字'
        )
        withdrawalReasonRef.current?.focus()
        return
      }
      if (!withdrawalTarget?.id) return

      setWithdrawing(true)
      try {
        const nextItem = await withdrawBusinessAttachment({
          id: withdrawalTarget.id,
          reason: normalized.reason,
          ...(ownerType === 'workflow_task'
            ? { expected_version: Number(ownerVersion || 0) }
            : {}),
        })
        if (nextItem?.id) {
          setAttachments((current) =>
            current.map((item) =>
              Number(item.id) === Number(nextItem.id) ? nextItem : item
            )
          )
        } else {
          await reload(normalizedOwnerId)
        }
        message.success('附件已撤销，撤销记录已保留')
        setWithdrawalTarget(null)
        setWithdrawalReason('')
      } catch (error) {
        message.error(getActionErrorMessage(error, '撤销业务附件'))
      } finally {
        setWithdrawing(false)
      }
    }, [
      normalizedOwnerId,
      ownerType,
      ownerVersion,
      reload,
      withdrawalReason,
      withdrawalTarget,
      withdrawBusinessAttachment,
    ])

    const handleClosePreview = useCallback(() => {
      setPreviewAttachment((current) => {
        if (current?.url) {
          URL.revokeObjectURL(current.url)
        }
        return null
      })
    }, [])

    function renderPreviewAction(item) {
      if (!isPreviewableAttachment(item)) return null
      return (
        <Button
          key="preview"
          size="small"
          aria-label="预览附件"
          icon={<EyeOutlined aria-hidden="true" />}
          loading={previewing}
          onClick={() => handlePreview(item)}
        >
          预览
        </Button>
      )
    }

    function renderWithdrawalAction(item) {
      if (!canWithdraw) return null
      const withdrawn = isBusinessAttachmentWithdrawn(item)
      const button = (
        <Button
          key="withdraw"
          danger
          size="small"
          aria-label="撤销附件"
          icon={<StopOutlined aria-hidden="true" />}
          disabled={withdrawn || uploading || preparing || withdrawing}
          onClick={() => openWithdrawal(item)}
        >
          撤销附件
        </Button>
      )
      if (!withdrawn) return button
      return (
        <Tooltip key="withdraw" title="该附件已撤销，不能重复撤销">
          <span>{button}</span>
        </Tooltip>
      )
    }

    function renderTransfer(item, transfer) {
      if (!transfer) return null
      switch (transfer.phase) {
        case 'waiting':
          return '等待上传'
        case 'reading':
          return '正在读取文件'
        case 'sending': {
          if (transfer.fraction === null) {
            return (
              <>
                <Spin size="small" /> 上传中
              </>
            )
          }
          // 浏览器提供的是整个 RPC 请求体的进度，按比例折算文件大小。
          const percent = Math.floor(transfer.fraction * 100)
          return (
            <div className="business-attachment-panel__transfer">
              <span>上传中</span>
              <span>
                {formatFileSize(Math.floor(item.file_size * transfer.fraction))} /{' '}
                {formatFileSize(item.file_size)}
              </span>
              <strong>{percent}%</strong>
              <Progress
                aria-label={`${item.file_name} 传输进度`}
                percent={percent}
                showInfo={false}
                size="small"
                strokeColor="var(--erp-primary)"
                trailColor="var(--erp-border)"
              />
            </div>
          )
        }
        case 'processing':
          return (
            <>
              <Spin size="small" /> 服务端处理中
            </>
          )
        case 'uploaded':
          return <Tag color="success">已上传</Tag>
        case 'issue':
          return isMutationResultUnknown(transfer.error)
            ? '结果待确认'
            : transfer.error instanceof UploadCancelledBeforeSend
              ? '已取消'
              : '上传失败'
        default:
          throw new Error('Invalid attachment transfer phase')
      }
    }

    function renderCancel(item, transfer) {
      if (!canUpload || !['reading', 'sending'].includes(transfer?.phase)) {
        return null
      }
      return (
        <Button
          className="erp-icon-action"
          icon={recordActionIcons.close}
          size="small"
          disabled={false}
          aria-label={`取消上传 ${item.file_name}`}
          onClick={() => queueRef.current?.cancel(item.uid)}
        >
          取消
        </Button>
      )
    }

    function renderAttachmentActions(item, transfer) {
      if (item.__kind === 'pending') {
        // 外层表单保存时会禁用字段，队列仍允许取消当前传输、移除未开始项。
        if (transfer && transfer.phase !== 'waiting') {
          return transfer.phase === 'uploaded'
            ? renderPreviewAction(item)
            : renderCancel(item, transfer)
        }
        if (!canUpload) return renderPreviewAction(item)
        return [
          renderPreviewAction(item),
          item.upload_status === 'unconfirmed' && !loadError ? (
            <Button
              className="erp-icon-action"
              icon={recordActionIcons.reload}
              key="recheck"
              size="small"
              loading={loading}
              disabled={uploading || preparing || withdrawing}
              onClick={() => reload(item.retry_owner_id)}
            >
              重新核对
            </Button>
          ) : null,
          item.upload_status === 'failed' && !uploadWithForm ? (
            <Button
              key="retry-pending"
              size="small"
              aria-label={`重试附件 ${item.file_name}`}
              icon={<RedoOutlined aria-hidden="true" />}
              disabled={uploading}
              onClick={() => handleRetryPendingAttachments([item])}
            >
              重试
            </Button>
          ) : null,
          <Button
            key="remove-pending"
            danger
            size="small"
            aria-label="移除待上传附件"
            icon={<DeleteOutlined aria-hidden="true" />}
            disabled={
              transfer?.phase === 'waiting' ? false : uploading || preparing
            }
            onClick={() => handleRemovePending(item)}
          >
            移除
          </Button>,
        ].filter(Boolean)
      }
      if (isBusinessAttachmentWithdrawn(item)) {
        return [renderWithdrawalAction(item)].filter(Boolean)
      }
      return [
        renderPreviewAction(item),
        <Button
          key="download"
          size="small"
          aria-label="下载附件"
          icon={<DownloadOutlined aria-hidden="true" />}
          onClick={() => handleDownload(item)}
        >
          下载
        </Button>,
        renderWithdrawalAction(item),
      ].filter(Boolean)
    }

    function renderAttachmentRow(item) {
      const key = item.uid || item.id
      const pending = item.__kind === 'pending'
      const transfer = uploadProgress?.rows.get(item.uid)
      const status = item.upload_status
      const failed = status === 'failed' || status === 'unconfirmed'
      const pendingLabel =
        status === 'failed'
          ? item.cancelled
            ? '已取消'
            : '上传失败'
          : status === 'unconfirmed'
            ? '结果待确认'
            : missingOwner || uploadWithForm
              ? '保存后上传'
              : '待上传'
      return (
        <article
          key={key}
          className={`business-attachment-panel__row${failed && !transfer ? ' business-attachment-panel__row--failed' : ''}`}
        >
          <BusinessAttachmentThumbnail item={item} download={downloadBusinessAttachment} />
          <div className="business-attachment-panel__file-copy">
            <span className="business-attachment-panel__file-name">
              {item.file_name}
            </span>
            <div className="business-attachment-panel__file-meta">
              <span>{formatFileSize(item.file_size)}</span>
              {item.attachment_type === PRINT_APPENDIX_ATTACHMENT_TYPE ? (
                <Tag color="purple">合同附图</Tag>
              ) : null}
              {!pending ? <SavedAttachmentAuditMeta item={item} /> : null}
            </div>
          </div>
          <div className="business-attachment-panel__phase">
            {transfer ? (
              renderTransfer(item, transfer)
            ) : pending ? (
              <Tag
                color={
                  status === 'unconfirmed'
                    ? 'warning'
                    : failed
                      ? 'error'
                      : 'blue'
                }
              >
                {pendingLabel}
              </Tag>
            ) : !isBusinessAttachmentWithdrawn(item) ? (
              <Tag color="success">已上传</Tag>
            ) : null}
            {!transfer && item.upload_error ? (
              <div
                className="business-attachment-panel__file-error"
                role="status"
              >
                {item.upload_error}
              </div>
            ) : null}
          </div>
          <div className="business-attachment-panel__row-actions">
            {renderAttachmentActions(item, transfer)}
          </div>
        </article>
      )
    }

    const showCategories =
      !imagesOnly && !uploadProgress && (!compact || listItems.length > 0)
    const formats = `支持图片、PDF、Office、WPS、邮件、文本与压缩包，${attachmentSizeHint}。`
    const waitingCount = uploadProgress
      ? [...uploadProgress.rows.values()].filter(
          ({ phase }) => phase === 'waiting'
        ).length
      : 0
    const activeIndex = uploadProgress
      ? [...uploadProgress.rows.keys()].indexOf(uploadProgress.active) + 1
      : 0
    const summary = uploadProgress ? (
      <div className="business-attachment-panel__summary" role="status">
        <strong>
          <UploadOutlined aria-hidden="true" /> {savedNotice ? `${savedNotice} · ` : ''}已上传{' '}
          {uploadProgress.succeeded} / {uploadProgress.rows.size} 个
        </strong>
        <span>
          {currentPhase === 'processing'
            ? `正在确认第 ${activeIndex} 个附件`
            : `正在上传第 ${activeIndex} 个附件`}
          {waitingCount ? `，还有 ${waitingCount} 个排队中` : ''}
        </span>
      </div>
    ) : compact && issueCount > 0 ? (
      <div className="business-attachment-panel__summary business-attachment-panel__summary--issue" role="status">
        <strong>{issueCount} 个附件尚未完成</strong>
        <span>
          {blockedCount
            ? '请先核对已上传文件，避免重复上传。'
            : '已上传的文件会保留，只需重试未完成项。'}
        </span>
      </div>
    ) : null
    const showHelp =
      (compact || sectioned) && (!missingOwner || canQueuePending)
    const toolbar =
      imagesOnly && !showHelp ? null : (
        <div className="business-attachment-panel__toolbar">
          {showCategories ? (
            <FilterChipGroup
              aria-label="附件分类"
              options={categoryOptions}
              value={category}
              onChange={setCategory}
            />
          ) : null}
          {showHelp ? (
            <BusinessHelpLabel
              iconOnly
              label={title}
              description={
                compact && canUpload
                  ? `${panelDescription} ${formats}`
                  : panelDescription
              }
            />
          ) : null}
        </div>
      )
    const saveHint =
      queuedAttachments.length > 0 &&
      (uploadWithForm || (missingOwner && canQueuePending))
    const canRetryHere =
      !uploadProgress &&
      !uploadWithForm &&
      canUpload &&
      retryablePendingAttachments.length > 1
    const canUploadHere =
      !uploadProgress &&
      !uploadWithForm &&
      canUpload &&
      !missingOwner &&
      queuedAttachments.length > 0
    const showFooter = Boolean(
      uploadProgress || saveHint || onClose || canRetryHere || canUploadHere
    )

    const separateToolbar = compact && showCategories
    const picker = (
      <div className="business-attachment-panel__picker">
        {compact ? (
          <div className="business-attachment-panel__compact-header">
            <span className="business-attachment-panel__compact-copy">
              <PaperClipOutlined aria-hidden="true" /> {title}{' '}
              {loading
                ? '正在读取'
                : loadError
                  ? '读取失败'
                  : listItems.length
                    ? `（${imagesOnly ? visibleItems.length : listItems.length}）`
                    : ''}
            </span>
            {separateToolbar ? null : toolbar}
          </div>
        ) : null}
        {(!compact && !sectioned) || (missingOwner && !canQueuePending) ? (
          <div className="business-attachment-panel__header">
            {!compact && variant === 'inline' ? (
              <BusinessHelpLabel
                label={title}
                description={!missingOwner ? panelDescription : undefined}
              />
            ) : !compact && !missingOwner ? (
              <BusinessHelpLabel
                label="附件说明"
                description={panelDescription}
              />
            ) : null}
            {missingOwner ? (
              <Typography.Paragraph type="secondary">
                {panelDescription}
              </Typography.Paragraph>
            ) : null}
          </div>
        ) : null}
        {!compact ? toolbar : null}
        {summary}
        {canUpload ? (
          <>
            <div
              hidden={Boolean(uploadProgress)}
              className={`business-attachment-panel__dropzone${dragging ? ' business-attachment-panel__dropzone--active' : ''}`}
              role="group"
              aria-label="添加附件"
              aria-disabled={uploadDisabled}
              onDragOver={(event) => {
                event.preventDefault()
                if (!uploadDisabled) setDragging(true)
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) {
                  setDragging(false)
                }
              }}
              onDrop={(event) => {
                event.preventDefault()
                setDragging(false)
                if (!uploadDisabled) {
                  prepareFiles(Array.from(event.dataTransfer.files || []))
                }
              }}
            >
              <div className="business-attachment-panel__upload-actions">
                <Button
                  type={compact ? 'default' : 'primary'}
                  icon={
                    compact ? (
                      <PlusOutlined aria-hidden="true" />
                    ) : (
                      <PaperClipOutlined aria-hidden="true" />
                    )
                  }
                  loading={preparing}
                  disabled={uploadDisabled}
                  onClick={() => inputRef.current?.click()}
                >
                  {uploadButtonText}
                </Button>
                {renderSelectionActions?.({ disabled: uploadDisabled, selectFiles: prepareFiles })}
                <Button
                  icon={recordActionIcons.attachment}
                  className="erp-icon-action business-attachment-panel__mobile-action"
                  disabled={uploadDisabled}
                  onClick={() => photoInputRef.current?.click()}
                >
                  选照片
                </Button>
                <Button
                  className="business-attachment-panel__mobile-action"
                  icon={<CameraOutlined aria-hidden="true" />}
                  disabled={uploadDisabled}
                  onClick={() => cameraInputRef.current?.click()}
                >
                  拍照
                </Button>
                {enablePrintAppendixUpload ? (
                  <Button
                    icon={<UploadOutlined aria-hidden="true" />}
                    disabled={uploadDisabled}
                    onClick={() => printAppendixInputRef.current?.click()}
                  >
                    选择合同附图
                  </Button>
                ) : null}
              </div>
              <div className="business-attachment-panel__hints">
                <span className="business-attachment-panel__drop-hint">
                  或拖拽文件至此
                </span>
                <span className="business-attachment-panel__upload-limit">
                  {compact ? (
                    <>
                      {missingOwner || uploadWithForm
                        ? '保存后自动上传'
                        : '选择后点击上传'}
                      {' · '}{attachmentSizeHint}
                    </>
                  ) : (
                    formats
                  )}
                </span>
              </div>
            </div>
            <input
              ref={inputRef}
              hidden
              multiple
              type="file"
              accept={ACCEPTED_ATTACHMENT_TYPES}
              onChange={handleFileChange}
            />
            <input
              ref={photoInputRef}
              aria-label="选择照片"
              hidden
              multiple
              type="file"
              accept={BUSINESS_ATTACHMENT_PHOTO_ACCEPT}
              onChange={handleFileChange}
            />
            <input
              ref={cameraInputRef}
              aria-label="拍照"
              hidden
              type="file"
              accept={BUSINESS_ATTACHMENT_PHOTO_ACCEPT}
              capture="environment"
              onChange={handleFileChange}
            />
            {enablePrintAppendixUpload ? (
              <input
                ref={printAppendixInputRef}
                hidden
                multiple
                type="file"
                accept={PRINT_APPENDIX_ACCEPT}
                onChange={(event) =>
                  handleFileChange(event, PRINT_APPENDIX_ATTACHMENT_TYPE)
                }
              />
            ) : null}
          </>
        ) : null}
      </div>
    )
    const showEmpty = !loadError && (
      loading || !compact || !canUpload || listItems.length > 0 ||
      (missingOwner && !canQueuePending)
    )
    const content = (
      <>
        <div className="business-attachment-panel__content">
          {picker}
          {separateToolbar ? toolbar : null}
          {loadError ? (
            <Alert
              type="error"
              showIcon
              message="附件列表加载失败"
              description={loadError.message}
              action={
                <Button
                  className="erp-icon-action"
                  icon={recordActionIcons.reload}
                  size="small"
                  disabled={uploading || preparing}
                  onClick={() => reload(loadError.ownerId)}
                >
                  重试加载
                </Button>
              }
            />
          ) : null}
          <Spin spinning={loading && visibleItems.length > 0}>
            <div
              className="business-attachment-panel__list"
              aria-label="附件列表"
              aria-busy={loading}
            >
              {visibleItems.length ? (
                visibleItems.map(renderAttachmentRow)
              ) : showEmpty ? (
                <Empty
                  className="business-attachment-panel__empty"
                  variant={compact ? 'inline' : 'default'}
                  state={loading ? 'loading' : 'empty'}
                  image={<PaperClipOutlined aria-hidden="true" />}
                  description={loading ? '正在加载附件…' : imagesOnly ? '暂无可查看的照片' : category === 'all'
                    ? emptyDescription
                    : '当前分类没有附件'}
                  detail={!compact && !loading && canUpload && !uploadDisabled
                    ? missingOwner ? '选择文件后，保存业务记录时上传' : '选择文件后先核对，再点击上传'
                    : undefined}
                />
              ) : null}
            </div>
          </Spin>
          {showFooter ? (
            <div className="business-attachment-panel__footer">
              <span className="business-attachment-panel__status" role="status">
                {uploadProgress
                  ? '附件处理中，请勿关闭页面。'
                  : uploadWithForm && saveHint
                    ? '待上传附件将在保存时上传'
                    : missingOwner && canQueuePending
                      ? '待上传附件将在保存业务记录后绑定'
                      : null}
              </span>
              <div className="business-attachment-panel__footer-actions">
                {onClose ? (
                  <Button
                    className="erp-icon-action"
                    icon={recordActionIcons.close}
                    disabled={uploading || preparing || withdrawing}
                    onClick={onClose}
                  >
                    关闭
                  </Button>
                ) : null}
                {canRetryHere ? (
                  <Button
                    icon={<RedoOutlined aria-hidden="true" />}
                    disabled={uploading || preparing}
                    onClick={() =>
                      handleRetryPendingAttachments(retryablePendingAttachments)
                    }
                  >
                    重试失败项（{retryablePendingAttachments.length}）
                  </Button>
                ) : null}
                {canUploadHere ? (
                  <Button
                    type="primary"
                    icon={<UploadOutlined aria-hidden="true" />}
                    loading={uploading}
                    disabled={preparing || uploading}
                    onClick={() => handleUploadQueuedAttachments()}
                  >
                    上传 {queuedAttachments.length} 个文件
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
        <BusinessModal
          size="confirm"
          centered
          destroyOnHidden
          open={Boolean(batchRetryState) && !uploading}
          title={
            batchIssueItems.every((item) => item.upload_status === 'unconfirmed')
              ? '附件上传结果待确认'
              : batchIssueItems.every((item) => item.cancelled)
                ? '附件上传已取消'
                : '部分附件上传失败'
          }
          okText={`重试失败项（${batchRetryState?.retryableItems.length || 0}）`}
          cancelText={
            (batchRetryState?.unconfirmedItems.length || 0) > 0
              ? '稍后核对'
              : '稍后处理'
          }
          confirmLoading={uploading}
          okButtonProps={{
            icon: <RedoOutlined aria-hidden="true" />,
            disabled:
              uploading || (batchRetryState?.retryableItems.length || 0) <= 0,
          }}
          maskClosable={!uploading}
          keyboard={!uploading}
          closable={!uploading}
          onCancel={handleDeferBatchRetry}
          onOk={handleBatchRetry}
        >
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Typography.Paragraph type="secondary">
              本轮共 {batchRetryState?.totalCount || 0} 个附件，已成功{' '}
              {batchRetryState?.succeededCount || 0} 个，未完成{' '}
              {batchIssueItems.length} 个。成功项已经保留，重试时不会重复上传。
            </Typography.Paragraph>
            {(batchRetryState?.unconfirmedItems.length || 0) > 0 ? (
              <Typography.Paragraph type="warning">
                “结果待确认”表示服务端可能已经收到文件。请先核对已上传文件，避免重复上传。
              </Typography.Paragraph>
            ) : null}
            <List
              size="small"
              dataSource={batchIssueItems}
              renderItem={(item) => (
                <List.Item>
                  <List.Item.Meta
                    title={item.file_name}
                    description={
                      <Space size={6} wrap>
                        <Tag
                          color={
                            item.upload_status === 'unconfirmed'
                              ? 'warning'
                              : 'error'
                          }
                        >
                          {item.upload_status === 'unconfirmed'
                            ? '结果待确认'
                            : item.cancelled
                              ? '已取消'
                              : '上传失败'}
                        </Tag>
                        <Typography.Text
                          type="secondary"
                          style={{ overflowWrap: 'anywhere' }}
                        >
                          {item.upload_error}
                        </Typography.Text>
                      </Space>
                    }
                  />
                </List.Item>
              )}
            />
          </Space>
        </BusinessModal>
        <BusinessModal
          size="confirm"
          centered
          destroyOnHidden
          open={Boolean(withdrawalTarget)}
          title="撤销附件"
          okText="确认撤销"
          cancelText="取消"
          confirmLoading={withdrawing}
          okButtonProps={{ danger: true }}
          maskClosable={!withdrawing}
          keyboard={!withdrawing}
          onCancel={closeWithdrawal}
          onOk={handleConfirmWithdrawal}
          afterOpenChange={(nextOpen) => {
            if (nextOpen) withdrawalReasonRef.current?.focus()
          }}
        >
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Typography.Paragraph type="secondary">
              撤销后不能再预览或下载；文件名、上传记录和撤销原因会继续保留。你可以另行上传正确附件。
            </Typography.Paragraph>
            <Typography.Text strong>
              {withdrawalTarget?.file_name || '当前附件'}
            </Typography.Text>
            <Input.TextArea
              ref={withdrawalReasonRef}
              aria-label="撤销原因"
              value={withdrawalReason}
              maxLength={255}
              showCount
              autoSize={{ minRows: 3, maxRows: 6 }}
              placeholder="填写撤销原因"
              onChange={(event) => setWithdrawalReason(event.target.value)}
            />
          </Space>
        </BusinessModal>
        <BusinessModal
          open={Boolean(previewAttachment)}
          title={previewAttachment?.file_name || '附件预览'}
          footer={null}
          size="columnOrder"
          destroyOnHidden
          onCancel={handleClosePreview}
        >
          {previewAttachment?.mime_type === 'application/pdf' ? (
            <iframe
              title={previewAttachment.file_name || 'PDF 附件预览'}
              className="business-attachment-panel__preview-frame"
              src={previewAttachment.url}
            />
          ) : (
            <div className="business-attachment-panel__preview-image-wrap">
              <BusinessImage
                className="business-attachment-panel__preview-image"
                src={previewAttachment?.url}
                alt={previewAttachment?.file_name || '附件预览'}
              />
            </div>
          )}
        </BusinessModal>
      </>
    )
    return sectioned ? (
      <BusinessFormSection title={title} layout="content">
        <div className={containerClassName}>{content}</div>
      </BusinessFormSection>
    ) : (
      <section id={sectionId} className={containerClassName} aria-label={title} data-detail-section={title} tabIndex={-1}>
        {content}
      </section>
    )
  }
)
