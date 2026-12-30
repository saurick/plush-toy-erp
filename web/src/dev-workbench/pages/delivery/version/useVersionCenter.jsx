import { useCallback, useEffect, useState } from 'react'
import { createBusinessTablePagination, DEFAULT_BUSINESS_PAGE_SIZE } from '@/common/utils/pagination.mjs'
import { versionRetention } from '../../../config/devRetention.mjs'
import { deploymentChecks, VersionOverview } from './VersionOverview.jsx'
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
  deliveryVersionsUnavailable,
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
  const [historySize, setHistorySize] = useState(DEFAULT_BUSINESS_PAGE_SIZE)
  const [versionSize, setVersionSize] = useState(DEFAULT_BUSINESS_PAGE_SIZE)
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
    pageSize: historySize,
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

  const [versionFilter, setVersionFilter] = useState('present')
  const [versionQuery, setVersionQuery] = useState('')
  const versionRows = versions.map((version) => ({ ...version, retention: versionRetention(version, summary) }))
  const query = versionQuery.trim().toLowerCase()
  const matches = versionRows.filter(({ version, gitSha }) =>
    !query || version.toLowerCase().includes(query) || gitSha.toLowerCase().includes(query)
  )
  const cleaned = matches.filter((row) => row.retention?.state === 'cleaned')
  const filteredVersions = versionFilter === 'all' ? matches : versionFilter === 'cleaned' ? cleaned
    : matches.filter((row) => row.retention?.state !== 'cleaned')
  const versionFilters = {
    options: [
      { value: 'present', label: '未清理', count: summary ? matches.length - cleaned.length : undefined },
      { value: 'cleaned', label: '已清理', count: summary ? cleaned.length : undefined },
      { value: 'all', label: '全部', count: summary ? matches.length : undefined },
    ],
    value: versionFilter,
    query: versionQuery,
    onChange: (value) => { setVersionFilter(value); setVersionPage(1) },
    onSearch: (value) => { setVersionQuery(value); setVersionPage(1) },
  }

  useEffect(() => {
    const pageCount = Math.max(
      1,
      Math.ceil(filteredVersions.length / versionSize)
    )
    setVersionPage((current) => Math.min(current, pageCount))
  }, [filteredVersions.length, versionSize, setVersionPage])

  const changeTablePage = useCallback((setPage, setSize, tableRef) => (nextPage, nextSize) => {
    setPage(nextPage)
    setSize(nextSize)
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

  const versionColumns = buildVersionColumns({
    currentTargetSha,
    initializationReady,
    selectedTargetDefinition,
    summaryFresh,
    targetRetention: target?.remote?.retention,
  })

  const operationColumns = buildOperationColumns()

  const checks = deploymentChecks({
    target, initializationPreflight, initializationReady, publicEntry, reading: refreshBusy, selectedTargetDefinition, targetPassed,
  })
  const versionOverview = (
    <VersionOverview
      key={`${deliverySnapshotKey}:${selectedTargetKey}`}
      summary={summary}
      initialLoading={initialLoading}
      recoverySearch={customerReady ? new URLSearchParams({
        view: 'drills', drill: 'backup-restore-isolated', customer: customerScope.customerKey, target: selectedTargetKey,
      }) : null}
      checkedAt={checkedAt}
      currentTargetSha={currentTargetSha}
      deliveryProviderName={deliveryProviderName}
      initializationPreflight={initializationPreflight}
      checks={checks}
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
      versions={versions}
      versionsUnavailable={deliveryVersionsUnavailable(summary)}
    />
  )

  const buildWorkspaceItems = (notices) => buildVersionWorkspace({
    activeView,
    notices,
    environmentSearch: customerReady ? new URLSearchParams({
      view: 'environments', customer: customerScope.customerKey, target: selectedTargetKey,
    }) : null,
    loadError,
    versionPagination: createBusinessTablePagination({
      pagination: { current: versionPage, pageSize: versionSize },
      total: filteredVersions.length,
      onChange: changeTablePage(setVersionPage, setVersionSize, versionTableRef),
    }),
    historyPagination: createBusinessTablePagination({
      pagination: { current: historyResult?.page ?? historyPage, pageSize: historySize },
      total: historyResult?.matched ?? 0,
      onChange: changeTablePage(setHistoryPage, setHistorySize, historyTableRef),
    }),
    clearOperationHistoryFilters,
    deliveryProviderName,
    filteredHistoryOperations,
    hasOperationHistoryFilters,
    historyResult,
    historyLoading,
    retryHistory,
    historyTableRef,
    initialLoading,
    operationColumns,
    operationDetail,
    openOperationDetail,
    operationHistoryFilters,
    operationHistoryPresentation,
    operationHistoryState,
    checks,
    selectedTargetDefinition,
    summary,
    summaryFresh,
    target,
    updateOperationHistoryFilter,
    versionColumns,
    versionOverview,
    versionTableRef,
    versionRows,
    filteredVersions,
    versionFilters,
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
