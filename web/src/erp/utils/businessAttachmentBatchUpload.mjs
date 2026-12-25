// 同一批按 uid 串行处理。进度快照不保存文件内容，也不把请求体发完当作上传成功。
export function createAttachmentUploadQueue(
  items,
  publish,
  { ownerType, ownerId } = {}
) {
  const rows = new Map(items.map(({ uid }) => [uid, { phase: 'waiting' }]))
  let active
  let controller
  let succeeded = 0
  let disposed = false
  function notify() {
    if (!disposed) publish({ rows: new Map(rows), active, succeeded })
  }
  return {
    ownerType,
    ownerId,
    get disposed() {
      return disposed
    },
    dispose() {
      disposed = true
      controller?.abort()
    },
    remove(uid) {
      if (rows.get(uid)?.phase !== 'waiting') return false
      rows.delete(uid)
      notify()
      return true
    },
    cancel(uid) {
      if (active === uid && rows.get(uid)?.phase !== 'processing') {
        controller?.abort()
      }
    },
    begin(uid) {
      if (disposed || !rows.has(uid)) return null
      active = uid
      controller = new AbortController()
      const { signal } = controller
      function onUploadProgress(fraction) {
        if (active !== uid || signal.aborted) return
        const phase = fraction === 1 ? 'processing' : 'sending'
        rows.set(uid, { phase, fraction })
        notify()
      }
      rows.set(uid, { phase: 'reading' })
      notify()
      return { signal, onUploadProgress }
    },
    finish(uid, issue) {
      if (issue) {
        rows.set(uid, { phase: 'issue', error: issue.error })
      } else {
        rows.set(uid, { phase: 'uploaded' })
        succeeded += 1
      }
      controller = null
      active = null
      notify()
    },
  }
}

export async function settleBusinessAttachmentBatchUpload(
  items,
  uploadAttachment,
  queue
) {
  if (typeof uploadAttachment !== 'function') {
    throw new TypeError('uploadAttachment must be a function')
  }

  const succeeded = []
  const failed = []
  for (const item of Array.isArray(items) ? items : []) {
    const options = queue?.begin(item.uid)
    if (queue && !options) continue
    let issue
    try {
      const value = await uploadAttachment(item, options)
      succeeded.push({ item, value })
    } catch (error) {
      issue = { item, error }
      failed.push(issue)
    }
    queue?.finish(item.uid, issue)
  }

  return {
    succeeded,
    failed,
  }
}
