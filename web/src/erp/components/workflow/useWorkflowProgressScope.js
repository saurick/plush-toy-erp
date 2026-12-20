import React from 'react'
import { getWorkflowTaskHandlingChain } from '../../api/workflowApi.mjs'
import { createLatestRequestCoordinator } from '../../hooks/useLatestRequestCoordinator.js'
import { isSourceActionPermissionDenied } from '../../utils/sourceActionAccess.mjs'
import { RpcErrorCode } from '../../../common/consts/errorCodes.generated.js'

const PAGE_SIZE = 100

// A source change invalidates only the order pages. Authorization and anchor
// changes invalidate both scopes before another response can be displayed.
export default function useWorkflowProgressScope({
  identity,
  readSequence,
  taskID,
  view,
  sourceKey = '',
  onUnavailable,
}) {
  const reads = React.useMemo(createLatestRequestCoordinator, [])
  const key = JSON.stringify([identity, view, sourceKey])
  const [request, setRequest] = React.useState(() => ({
    key,
    sourceKey,
    offset: 0,
    retry: 0,
  }))
  const [result, setResult] = React.useState(null)
  const [sourceOptions, setSourceOptions] = React.useState(null)
  if (request.key !== key) {
    setRequest({ key, sourceKey, offset: 0, retry: 0 })
    setResult(null)
  }
  const offset = request?.key === key ? request.offset : 0
  const retry = request?.key === key ? request.retry : 0
  const pageSource = offset ? request.sourceKey : sourceKey
  React.useEffect(() => {
    const read = reads.begin('handling-chain')
    const sequence = ++readSequence.current
    getWorkflowTaskHandlingChain(taskID, {
      view,
      offset,
      sourceKey: pageSource,
      signal: read.signal,
    }).then(
      (data) => {
        if (!read.isCurrent()) return
        if (view === 'order') {
          setSourceOptions({ identity, sources: data.sources })
        }
        setResult((previous) => {
          const pageItems = data.items.map((item) => ({
            ...item,
            progressReadSequence: sequence,
          }))
          const items =
            offset && previous?.key === key
              ? [...previous.items, ...pageItems]
              : pageItems
          return {
            key,
            offset,
            retry,
            items: [...new Map(items.map((item) => [item.id, item])).values()],
            sourceKey: data.source_key,
            truncated: data.truncated,
          }
        })
      },
      (error) => {
        if (!read.isCurrent()) return
        if (isSourceActionPermissionDenied(error)) {
          onUnavailable('denied')
          return
        }
        if (Number(error?.code) === RpcErrorCode.RESOURCE_NOT_FOUND || Number(error?.httpStatus) === 404) {
          onUnavailable('missing')
          return
        }
        setResult((previous) =>
          offset && previous?.key === key
            ? { ...previous, failedOffset: offset, retry, error: true }
            : { key, offset, retry, items: [], error: true }
        )
      }
    ).finally(read.finish)
    return () => reads.abortAll()
  }, [identity, key, offset, pageSource, retry, taskID, view, onUnavailable, readSequence, reads])
  const current = result?.key === key ? result : null
  const busy =
    !current ||
    current.retry !== retry ||
    (current.offset !== offset && current.failedOffset !== offset)
  const next = React.useCallback(() => {
    if (busy || !current) return
    setRequest(
      current.error
        ? { key, offset, retry: retry + 1, sourceKey: pageSource }
        : {
            key,
            offset: offset + PAGE_SIZE,
            retry: 0,
            sourceKey: current.sourceKey || '',
          }
    )
  }, [busy, current, key, offset, pageSource, retry])
  return {
    items: current?.items,
    sourceKey: current?.sourceKey,
    sources: sourceOptions?.identity === identity ? sourceOptions.sources : [],
    truncated: Boolean(current?.truncated),
    error: !busy && Boolean(current?.error),
    busy,
    next,
  }
}
