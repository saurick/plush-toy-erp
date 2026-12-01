import React from 'react'
import { getWorkflowTaskHandlingChain } from '../../api/workflowApi.mjs'
import { createLatestRequestCoordinator } from '../../hooks/useLatestRequestCoordinator.js'

const PAGE_SIZE = 100

// A source change invalidates only the order pages. Authorization and anchor
// changes invalidate both scopes before another response can be displayed.
export default function useWorkflowProgressScope({
  identity,
  readSequence,
  taskID,
  view,
  sourceKey = '',
  restoreOffset = 0,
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
      () => {
        if (!read.isCurrent()) return
        setResult((previous) =>
          offset && previous?.key === key
            ? { ...previous, failedOffset: offset, retry, error: true }
            : { key, offset, retry, items: [], error: true }
        )
      }
    ).finally(read.finish)
    return () => reads.abortAll()
  }, [identity, key, offset, pageSource, retry, taskID, view, readSequence, reads])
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
  React.useEffect(() => {
    if (
      current?.truncated &&
      !current.error &&
      !busy &&
      offset < restoreOffset
    ) {
      next()
    }
  }, [current, offset, restoreOffset, busy, next])
  return {
    items: current?.items,
    sourceKey: current?.sourceKey,
    sources: sourceOptions?.identity === identity ? sourceOptions.sources : [],
    offset: current?.offset || 0,
    truncated: Boolean(current?.truncated),
    error: !busy && Boolean(current?.error),
    busy,
    next,
  }
}
