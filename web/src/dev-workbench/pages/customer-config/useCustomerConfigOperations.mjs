import { useEffect, useState } from 'react'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { RELEASE_TASK, REVIEW_TASK, releaseHistoryForBatch } from './navigation.mjs'

export function useCustomerConfigOperations({
  activeTask,
  overview,
  requestedReleaseBatch,
}) {
  const { customerKey } = overview
  const ready = overview.status === 'ready'
  const api = overview.importSummary || {}
  const {
    uiReleaseBatchesApiPath,
    uiOperationsApiPath,
  } = api
  const [dryRunState, setDryRunState] = useState({ status: 'idle' })
  const [releaseTarget, setReleaseTarget] = useState('')
  const [releaseBatchesState, setReleaseBatchesState] = useState({
    status: 'idle',
    batches: [],
  })
  const [historyState, setHistoryState] = useState({
    status: 'idle',
    operations: [],
  })
  const canReadHistory = activeTask !== REVIEW_TASK && ready && (api.canRunUiDryRun || api.canCheckReleaseReadiness)
  const [readAttempt, setReadAttempt] = useState(0)
  const releaseBatch =
    releaseBatchesState.customerKey === customerKey && releaseBatchesState.status === 'success' &&
    releaseBatchesState.batches.includes(requestedReleaseBatch)
      ? requestedReleaseBatch
      : ''
  const previousRelease = releaseTarget && historyState.status === 'success' && releaseHistoryForBatch(
    historyState.operations,
    releaseBatch,
    releaseTarget
  )
  // A stored check belongs to its original source snapshot. It cannot qualify
  // the current working tree or a different evidence batch for publication.
  const releaseState = historyState.status === 'loading' ? { status: 'loading' } : historyState.status === 'error' ? { status: 'unavailable' }
    : previousRelease ? { status: 'historical', operation: previousRelease, result: previousRelease.result }
      : { status: 'idle' }

  useEffect(() => {
    setReleaseTarget('')
    setReleaseBatchesState({ status: 'idle', batches: [] })
    setHistoryState({ status: 'idle', operations: [] })
    setDryRunState({ status: 'idle' })
  }, [customerKey])

  useEffect(() => {
    if (activeTask !== RELEASE_TASK || !ready || !api.canCheckReleaseReadiness || !uiReleaseBatchesApiPath) return undefined
    const controller = new AbortController()
    const url = new URL(uiReleaseBatchesApiPath, window.location.origin)
    url.searchParams.set('customerKey', customerKey)
    setReleaseBatchesState({ status: 'loading', batches: [] })
    fetch(`${url.pathname}${url.search}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('发布批次读取失败')
        return response.json()
      })
      .then((payload) => {
        if (controller.signal.aborted) return
        setReleaseBatchesState({
          customerKey,
          status: 'success',
          batches: Array.isArray(payload.batches) ? payload.batches : [],
        })
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        setReleaseBatchesState({
          status: 'error',
          batches: [],
          error: getActionErrorMessage(error, '发布批次读取失败'),
        })
      })
    return () => controller.abort()
  }, [activeTask, api.canCheckReleaseReadiness, customerKey, readAttempt, ready, uiReleaseBatchesApiPath])

  useEffect(() => {
    if (!canReadHistory || !uiOperationsApiPath) return undefined
    const controller = new AbortController()
    setHistoryState({ status: 'loading', operations: [] })
    setDryRunState({ status: 'idle' })
    const url = new URL(uiOperationsApiPath, window.location.origin)
    url.searchParams.set('customerKey', customerKey)
    fetch(`${url.pathname}${url.search}`, {
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('操作历史读取失败')
        return response.json()
      })
      .then((payload) => {
        if (controller.signal.aborted) return
        if (!Array.isArray(payload.operations)) throw new Error('操作历史格式无效')
        const operations = payload.operations.filter((item) => item?.customerKey === customerKey &&
          (item.result?.customerKey === undefined || item.result.customerKey === customerKey))
        setHistoryState({ status: 'success', operations })
        const previous = operations.find((item) => item.action === 'dry-run')
        if (previous?.status === 'passed' && previous.result) {
          setDryRunState({
            status: 'success',
            historical: true,
            result: previous.result,
          })
        } else if (['failed', 'not_proven'].includes(previous?.status)) {
          setDryRunState({
            status: 'error',
            error:
              previous.status === 'not_proven'
                ? '上次样本试跑结果未证明，需先核对原记录。'
                : '上次样本试跑失败。',
          })
        }
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        setHistoryState({
          status: 'error',
          operations: [],
          error: getActionErrorMessage(error, '操作历史读取失败'),
        })
      })
    return () => controller.abort()
  }, [canReadHistory, customerKey, readAttempt, uiOperationsApiPath])

  return {
    dryRunState: historyState.status === 'loading' ? { status: 'loading' } :
      historyState.status === 'error' ? { status: 'unavailable' } : dryRunState,
    releaseState,
    releaseBatchesState,
    historyState,
    releaseBatch,
    releaseTarget,
    setReleaseTarget,
    retryRead: () => setReadAttempt((attempt) => attempt + 1),
  }
}
