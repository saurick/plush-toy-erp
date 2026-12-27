import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { MigrationPath } from './MigrationPath.jsx'
import { buildMigrationColumns } from './buildMigrationColumns.jsx'
import {
  MIGRATION_VIEW_ITEMS,
  OPERATION_POLL_INTERVAL_MS,
  DATABASE_MIGRATION_SNAPSHOT_KEY,
  issueText,
  upsertOperation,
  runtimePresentation,
  toolReadinessPresentation,
} from './shared.jsx'
import { message } from '@/common/utils/antdApp'
import { deliveryReadErrorMessage } from '../readError.mjs'
import {
  MIGRATION_SESSION_REJECTED,
  createDevDatabaseMigrationClient,
  databaseMigrationPathStatuses,
  databaseMigrationPreparationAvailable,
  databaseMigrationReadyPlanStatus,
  databaseMigrationUpgradePresentation,
  databaseMigrationVersionsMatch,
  isDatabaseMigrationOperationPolling,
  isDatabaseMigrationOperationId,
  selectActiveDatabaseMigrationOperation,
  selectDatabaseMigrationPathOperation,
  unresolvedDatabaseMigrationOperation,
} from '../../../config/devDatabaseMigration.mjs'
import {
  formatDevSummaryCheckedAt,
  loadDevSummarySnapshot,
  readDevSummarySnapshot,
  updateDevSummarySnapshot,
} from '../../../config/devSummarySnapshot.mjs'
import { isDevDatabaseMigrationRecoveryActive } from '../../../config/devRuntimeRecovery.mjs'

export function useDatabaseMigration() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { state } = useLocation()
  const activeView = MIGRATION_VIEW_ITEMS.some(
    (item) => item.value === searchParams.get('view')
  )
    ? searchParams.get('view')
    : 'migration'
  const selectView = (value) =>
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      next.set('view', value)
      next.delete('operation')
      return next
    }, { state, preventScrollReset: true })
  const recoveryActive = isDevDatabaseMigrationRecoveryActive()
  const client = useMemo(() => createDevDatabaseMigrationClient(), [])
  const initialSnapshot = useMemo(
    () => readDevSummarySnapshot(DATABASE_MIGRATION_SNAPSHOT_KEY),
    []
  )
  const [summary, setSummary] = useState(initialSnapshot?.summary || null)
  const summaryRef = useRef(initialSnapshot?.summary || null)
  const [initialLoading, setInitialLoading] = useState(!initialSnapshot)
  const [refreshing, setRefreshing] = useState(false)
  const [summaryFresh, setSummaryFresh] = useState(false)
  const [checkedAt, setCheckedAt] = useState(initialSnapshot?.checkedAt || '')
  const [loadError, setLoadError] = useState('')
  const [actionKey, setActionKey] = useState('')
  const [confirmationOperation, setConfirmationOperation] = useState(null)
  const [confirmationText, setConfirmationText] = useState('')
  const [loadedDetail, setLoadedDetail] = useState(null)
  const [submittedOperationId, setSubmittedOperationId] = useState('')
  const [executeReadbackId, setExecuteReadbackId] = useState('')
  const [readingOperation, setReadingOperation] = useState(false)
  const mutationInFlightRef = useRef(false)
  const refreshRequestRef = useRef(0)

  const updateSummary = useCallback((update) => {
    const { current } = summaryRef
    const next = typeof update === 'function' ? update(current) : update
    if (!next) return current
    summaryRef.current = next
    updateDevSummarySnapshot(DATABASE_MIGRATION_SNAPSHOT_KEY, () => next)
    setSummary(next)
    return next
  }, [])

  const refresh = useCallback(async () => {
    const requestId = refreshRequestRef.current + 1
    refreshRequestRef.current = requestId
    const hasVisibleSummary = Boolean(summaryRef.current)
    setInitialLoading(!hasVisibleSummary)
    setRefreshing(hasVisibleSummary)
    setSummaryFresh(false)
    setLoadError('')
    try {
      const snapshot = await loadDevSummarySnapshot(
        DATABASE_MIGRATION_SNAPSHOT_KEY,
        () => client.summary()
      )
      if (refreshRequestRef.current !== requestId) return false
      summaryRef.current = snapshot.summary
      setSummary(snapshot.summary)
      setCheckedAt(snapshot.checkedAt)
      setSummaryFresh(true)
      return true
    } catch (error) {
      if (refreshRequestRef.current !== requestId) return false
      setLoadError(deliveryReadErrorMessage(error, '读取数据库迁移状态'))
      return false
    } finally {
      if (refreshRequestRef.current === requestId) {
        setInitialLoading(false)
        setRefreshing(false)
      }
    }
  }, [client])

  useEffect(() => {
    refresh()
    return () => {
      refreshRequestRef.current += 1
    }
  }, [refresh])

  const operations = summary?.operations || []
  const requestedOperation = searchParams.get('operation')
  const detailId = isDatabaseMigrationOperationId(requestedOperation) ? requestedOperation : ''
  const knownDetail = operations.find(({ id }) => id === detailId)
  useEffect(() => {
    if (!detailId || knownDetail || refreshing || initialLoading) return undefined
    let cancelled = false
    setLoadedDetail(null)
    client.operation(detailId).then((operation) => {
      if (!cancelled) setLoadedDetail({ id: detailId, operation })
    }).catch(() => {
      if (!cancelled) setLoadedDetail({ id: detailId, operation: null })
    })
    return () => { cancelled = true }
  }, [client, detailId, knownDetail, refreshing, initialLoading])
  const setOperationDetail = (record) => setSearchParams((current) => {
    const next = new URLSearchParams(current)
    if (record) next.set('operation', record.id)
    else next.delete('operation')
    return next
  }, { state, preventScrollReset: true })

  const activeOperation = selectActiveDatabaseMigrationOperation(operations)
  const pollingOperation = operations.find((operation) =>
    isDatabaseMigrationOperationPolling(operation.status)
  )

  useEffect(() => {
    if (!pollingOperation) return undefined
    let cancelled = false
    let timer = 0
    const poll = async () => {
      try {
        const operation = await client.operation(pollingOperation.id)
        if (cancelled) return
        updateSummary((current) =>
          current
            ? {
                ...current,
                operations: upsertOperation(
                  current.operations || [],
                  operation
                ),
              }
            : current
        )
        if (!isDatabaseMigrationOperationPolling(operation.status)) {
          await refresh()
          return
        }
      } catch (error) {
        if (!cancelled) {
          message.error(deliveryReadErrorMessage(error, '读取迁移操作状态'))
        }
      }
      if (!cancelled) {
        timer = window.setTimeout(poll, OPERATION_POLL_INTERVAL_MS)
      }
    }

    timer = window.setTimeout(poll, OPERATION_POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [client, pollingOperation, refresh, updateSummary])

  const performAction = async (key, action) => {
    if (
      !summaryFresh ||
      !recoveryActive || summaryRef.current?.readOnly !== false ||
      readbackId ||
      mutationInFlightRef.current
    ) {
      return null
    }
    mutationInFlightRef.current = true
    setSummaryFresh(false)
    setActionKey(key)
    if (action.action === 'execute') setSubmittedOperationId(action.operationId)
    try {
      const operation = await client.act(action)
      if (action.action === 'upgrade') setSubmittedOperationId(operation.id)
      updateSummary((current) =>
        current
          ? {
              ...current,
              operations: upsertOperation(current.operations || [], operation),
            }
          : current
      )
      if (['blocked', 'failed', 'not_proven'].includes(operation.status)) {
        message.warning(issueText(operation.issues) || operation.message)
      } else if (operation.status === 'passed') {
        message.success(operation.message)
      } else {
        message.info(
          action.action === 'upgrade'
              ? '正在检查并演练，常规变更通过后将自动升级'
              : action.action === 'restart'
                ? '已开始重启本地后端'
                : '已接受确认，开始升级数据库'
        )
      }
      refresh()
      return operation
    } catch (error) {
      if (error?.notExecuted === true) {
        setConfirmationOperation(null)
        setConfirmationText('')
        message.warning(MIGRATION_SESSION_REJECTED)
        await refresh()
        return null
      }
      if (action.action === 'execute') {
        setExecuteReadbackId(action.operationId)
        setConfirmationOperation(null)
        setConfirmationText('')
        message.warning('执行请求的回执未取得，请先只读核对本次操作')
        return null
      }
      message.warning('未能确认本次操作结果，请先刷新状态并核对操作记录，避免重复提交')
      await refresh()
      return null
    } finally {
      mutationInFlightRef.current = false
      setActionKey('')
    }
  }

  const target = summary?.target
  const runtime = summary?.runtime
  const tools = summary?.tools
  const readOnly = !recoveryActive || summary?.readOnly !== false
  const runtimeState = runtimePresentation(runtime)
  const toolState = toolReadinessPresentation(tools)
  const pendingFiles = target?.pendingFiles
  const isLatest = pendingFiles === 0
  const pathOperation = selectDatabaseMigrationPathOperation(summary)
  const pathStatuses = databaseMigrationPathStatuses(pathOperation)
  const upgradeState = executeReadbackId ? {
    type: 'warning',
    label: '执行结果待核对',
    description: '执行请求的回执未取得，请先只读核对本次操作。',
  } : databaseMigrationUpgradePresentation(summary)
  const hasRunningOperation = operations.some((operation) =>
    ['preparing', 'applying', 'restarting'].includes(operation.status)
  )
  const planStatus = databaseMigrationReadyPlanStatus(summary, activeOperation)
  const pendingReadback = unresolvedDatabaseMigrationOperation(summary)
  const readbackId = executeReadbackId || pendingReadback?.id
  const latestCandidateOperation = operations.find(({ kind }) => kind === 'migration')
  const readyOperation = !readbackId && planStatus === 'current' ? activeOperation : null
  const canPrepare =
    !readOnly && summaryFresh && !actionKey && !readbackId && databaseMigrationPreparationAvailable(summary)
  const canRestart =
    summaryFresh &&
    !readOnly &&
    !actionKey &&
    !readbackId &&
    summary?.status === 'success' &&
    (isLatest || runtime?.bundleId) &&
    !runtime?.available &&
    !hasRunningOperation
  const refreshBusy = initialLoading || refreshing
  const refreshStatusText = initialLoading
    ? '正在读取最新状态'
    : refreshing
      ? `核对中 · 上次 ${formatDevSummaryCheckedAt(checkedAt)}`
      : summaryFresh
        ? `已核对 ${formatDevSummaryCheckedAt(checkedAt)}`
        : summary
          ? `上次 ${formatDevSummaryCheckedAt(checkedAt)} · 仅供参考`
          : '尚未取得可用状态'

  const columns = buildMigrationColumns()

  const readbackOperation = async () => {
    if (!readbackId || readingOperation) return
    setReadingOperation(true)
    try {
      const operation = await client.operation(readbackId)
      updateSummary((current) => current && { ...current, operations: upsertOperation(current.operations, operation) })
      setExecuteReadbackId('')
      await refresh()
      setOperationDetail(operation)
    } catch {
      message.warning('暂时无法读取本次操作；可在操作记录中继续核对')
    } finally {
      setReadingOperation(false)
    }
  }

  const migrationFlow = (
    <MigrationPath pathOperation={pathOperation} pathStatuses={pathStatuses} />
  )
  return {
    actionKey,
    activeOperation,
    activeView,
    canPrepare,
    canRestart,
    columns,
    confirmationOperation,
    confirmationText,
    hasRunningOperation,
    initialLoading,
    isLatest,
    versionsMatch: databaseMigrationVersionsMatch(summary),
    loadError,
    migrationFlow,
    operationDetail: knownDetail ?? (loadedDetail?.id === detailId ? loadedDetail.operation : null),
    detailUnavailable: Boolean(detailId && !knownDetail && loadedDetail?.id === detailId && !loadedDetail.operation),
    operations,
    pathOperation,
    currentExecutionVerified: pathOperation?.id === submittedOperationId && pathStatuses.at(-1) === 'finish',
    latestCandidateOperation,
    planStatus,
    readbackId,
    readbackOperation,
    readingOperation,
    pendingFiles,
    performAction,
    readOnly,
    readyOperation,
    recoveryActive,
    refresh,
    refreshBusy,
    refreshStatusText,
    runtime,
    runtimeState,
    selectView,
    setConfirmationOperation,
    setConfirmationText,
    setOperationDetail,
    summary,
    summaryFresh,
    target,
    toolState,
    tools,
    upgradeState,
  }
}
