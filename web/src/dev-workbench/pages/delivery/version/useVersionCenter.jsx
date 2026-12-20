import { useCallback, useEffect } from 'react'
import { VersionOverview } from './VersionOverview.jsx'
import { buildVersionCenterModel } from './buildVersionCenterModel.mjs'
import { useOperationHistory } from './useOperationHistory.jsx'
import { useVersionCenterState } from './useVersionCenterState.jsx'
import { buildVersionWorkspace } from './buildVersionWorkspace.jsx'
import { buildOperationColumns } from './buildOperationColumns.jsx'
import { buildVersionColumns } from './buildVersionColumns.jsx'
import {
  OPERATION_POLL_INTERVAL_MS,
  POLLING_OPERATION_STATUSES,
  upsertOperation,
} from './shared.jsx'
import { message } from '@/common/utils/antdApp'
import { deliveryReadErrorMessage } from '../readError.mjs'
import {
  DEV_VERSION_CENTER_VIEW_HISTORY,
  DEV_VERSION_CENTER_VIEW_VERSIONS,
  DEV_VERSION_CENTER_VERSION_PAGE_SIZE,
} from '../../../config/devDelivery.mjs'
import { formatDevSummaryCheckedAt } from '../../../config/devSummarySnapshot.mjs'

export function useVersionCenter() {
  const {
    activeDeliverySnapshotKeyRef,
    activeOperationScopeRef,
    activeView,
    checkedAt,
    clearOperationDetailFocusRestoreTimer,
    clearOperationHistoryFilters,
    client,
    closeOperationDetail,
    customerReady,
    customerScope,
    deliveryProviderName,
    deliverySnapshotKey,
    historyPage,
    historyTableRef,
    initialLoading,
    loadError,
    operationDetail,
    operationDetailLoading,
    operationDetailRequestRef,
    operationDetailAbortRef,
    operationDetailTriggerRef,
    operationHistoryFilters,
    operationPollError,
    qualityGateError,
    qualityGateSummary,
    refresh,
    refreshing,
    restoreOperationDetailTriggerFocus,
    selectView,
    selectedTargetKey,
    setHistoryPage,
    setOperationDetail,
    setOperationDetailLoading,
    setOperationPollError,
    setSelectedTargetKey,
    setVersionPage,
    summary,
    summaryFresh,
    updateOperationHistoryFilter,
    updateSummary,
    versionPage,
    versionTableRef,
    workspaceRef,
  } = useVersionCenterState()

  const {
    currentTargetSha,
    hasOperationHistoryFilters,
    initializationPreflight,
    initializationReady,
    openOperations,
    operationCachePresentation,
    operationDetailIdempotency,
    operationDetailNeedsRetryCard,
    operationDetailView,
    operationReleaseMetricItems,
    operationServerDigest,
    operationTargetMetricItems,
    operationWebDigest,
    operations,
    pollingOperationId,
    publicEntry,
    qualityGateIdentityCurrent,
    releaseDecision,
    repository,
    selectedTargetDefinition,
    strictProof,
    strictSummaryLabel,
    target,
    targetPassed,
    versions,
  } = buildVersionCenterModel({
    customerReady,
    initialLoading,
    loadError,
    operationDetail,
    operationHistoryFilters,
    qualityGateError,
    qualityGateSummary,
    refreshing,
    selectedTargetKey,
    summary,
    summaryFresh,
  })
  const {
    historyResult,
    historyLoading,
    retryHistory,
    filteredHistoryOperations,
    operationHistoryPresentation,
    operationHistoryState,
  } = useOperationHistory({
    client,
    enabled: customerReady && activeView === DEV_VERSION_CENTER_VIEW_HISTORY,
    scope: deliverySnapshotKey,
    filters: operationHistoryFilters,
    page: historyPage,
    refreshKey: checkedAt,
    setPage: setHistoryPage,
  })
  const refreshBusy = initialLoading || refreshing
  const refreshStatusText = initialLoading
    ? '正在读取最新状态'
    : refreshing
      ? `正在后台核对，当前显示 ${formatDevSummaryCheckedAt(checkedAt)} 的结果`
      : summaryFresh
        ? `已核对 ${formatDevSummaryCheckedAt(checkedAt)}`
        : summary
          ? `显示 ${formatDevSummaryCheckedAt(checkedAt)} 的上次结果`
          : '尚未取得可用状态'

  useEffect(() => {
    const pageCount = Math.max(
      1,
      Math.ceil(versions.length / DEV_VERSION_CENTER_VERSION_PAGE_SIZE)
    )
    setVersionPage((current) => Math.min(current, pageCount))
  }, [versions.length, setVersionPage])

  const changeTablePage = useCallback((setPage, tableRef, nextPage) => {
    setPage(nextPage)
    window.requestAnimationFrame(() => {
      tableRef.current?.scrollIntoView({ block: 'start' })
    })
  }, [])

  useEffect(() => {
    if (!pollingOperationId) {
      setOperationPollError('')
      return undefined
    }

    let cancelled = false
    const controller = new AbortController()
    let timer = 0
    const poll = async () => {
      try {
        const operation = await client.operation(pollingOperationId, { signal: controller.signal })
        if (cancelled) return
        setOperationPollError('')
        setOperationDetail((current) =>
          current?.id === operation.id
            ? { ...current, ...operation, evidence: operation.evidence ?? current.evidence }
            : current
        )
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
        if (!POLLING_OPERATION_STATUSES.has(operation.status)) {
          await refresh()
          return
        }
      } catch (error) {
        if (cancelled) return
        setOperationPollError(deliveryReadErrorMessage(error, '读取操作状态'))
      }
      if (!cancelled) {
        timer = window.setTimeout(poll, OPERATION_POLL_INTERVAL_MS)
      }
    }

    timer = window.setTimeout(poll, OPERATION_POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [
    client,
    pollingOperationId,
    refresh,
    updateSummary,
    setOperationDetail,
    setOperationPollError,
  ])

  const openOperationDetail = async (operation, trigger) => {
    const requestedSnapshotKey = deliverySnapshotKey
    const requestedOperationScope = activeOperationScopeRef.current
    if (
      !customerReady ||
      activeDeliverySnapshotKeyRef.current !== requestedSnapshotKey
    ) {
      return
    }
    const requestId = operationDetailRequestRef.current + 1
    operationDetailRequestRef.current = requestId
    operationDetailAbortRef.current?.abort()
    const controller = new AbortController()
    operationDetailAbortRef.current = controller
    clearOperationDetailFocusRestoreTimer()
    operationDetailTriggerRef.current = trigger
    setOperationDetail(operation)
    setOperationDetailLoading(true)
    try {
      const nextOperation = await client.operation(operation.id, {
        target: operation.target,
        signal: controller.signal,
      })
      if (
        operationDetailRequestRef.current !== requestId ||
        activeOperationScopeRef.current !== requestedOperationScope ||
        activeDeliverySnapshotKeyRef.current !== requestedSnapshotKey
      ) {
        return
      }
      setOperationDetail(nextOperation)
    } catch (error) {
      if (
        operationDetailRequestRef.current !== requestId ||
        activeOperationScopeRef.current !== requestedOperationScope ||
        activeDeliverySnapshotKeyRef.current !== requestedSnapshotKey
      ) {
        return
      }
      message.error(deliveryReadErrorMessage(error, '读取操作详情'))
    } finally {
      if (
        operationDetailRequestRef.current === requestId &&
        activeOperationScopeRef.current === requestedOperationScope &&
        activeDeliverySnapshotKeyRef.current === requestedSnapshotKey
      ) {
        setOperationDetailLoading(false)
      }
    }
  }

  const versionColumns = buildVersionColumns({ currentTargetSha, initializationReady, selectedTargetDefinition })

  const operationColumns = buildOperationColumns({ openOperationDetail })

  const versionOverview = (
    <VersionOverview
      compact={activeView === DEV_VERSION_CENTER_VIEW_VERSIONS}
      checkedAt={checkedAt}
      currentTargetSha={currentTargetSha}
      deliveryProviderName={deliveryProviderName}
      initializationPreflight={initializationPreflight}
      initializationReady={initializationReady}
      publicEntry={publicEntry}
      qualityGateIdentityCurrent={qualityGateIdentityCurrent}
      reading={refreshBusy}
      releaseDecision={releaseDecision}
      repository={repository}
      selectedTargetDefinition={selectedTargetDefinition}
      showPrevious={Boolean(summary && !summaryFresh)}
      strictProof={strictProof}
      strictSummaryLabel={strictSummaryLabel}
      target={target}
      targetPassed={targetPassed}
      versions={versions}
    />
  )

  const buildWorkspaceItems = (notices) => buildVersionWorkspace({
    activeView,
    notices,
    environmentSearch: customerReady ? new URLSearchParams({
      view: 'server', section: 'targets', customer: customerScope.customerKey, target: selectedTargetKey,
    }) : null,
    recoverySearch: customerReady ? new URLSearchParams({
      view: 'drills', drill: 'backup-restore-isolated', customer: customerScope.customerKey, target: selectedTargetKey,
    }) : null,
    loadError,
    changeTablePage,
    clearOperationHistoryFilters,
    deliveryProviderName,
    filteredHistoryOperations,
    hasOperationHistoryFilters,
    historyResult,
    historyLoading,
    retryHistory,
    historyPage,
    historyTableRef,
    initialLoading,
    operationColumns,
    openOperationDetail,
    operationHistoryFilters,
    operationHistoryPresentation,
    operationHistoryState,
    operations,
    selectedTargetDefinition,
    setHistoryPage,
    setVersionPage,
    summary,
    summaryFresh,
    target,
    updateOperationHistoryFilter,
    versionColumns,
    versionOverview,
    versionPage,
    versionTableRef,
    versions,
  })
  return {
    activeView,
    clearOperationDetailFocusRestoreTimer,
    closeOperationDetail,
    customerReady,
    customerScope,
    loadError,
    openOperations,
    openOperationDetail,
    unprovenOperations: operations.filter((operation) => operation.status === 'not_proven'),
    operationCachePresentation,
    operationDetail,
    operationDetailIdempotency,
    operationDetailLoading,
    operationDetailNeedsRetryCard,
    operationDetailView,
    operationPollError,
    operationReleaseMetricItems,
    operationServerDigest,
    operationTargetMetricItems,
    operationWebDigest,
    refresh,
    refreshBusy,
    refreshStatusText,
    restoreOperationDetailTriggerFocus,
    selectView,
    selectedTargetDefinition,
    selectedTargetKey,
    setSelectedTargetKey,
    summary,
    summaryFresh,
    buildWorkspaceItems,
    workspaceRef,
  }
}
