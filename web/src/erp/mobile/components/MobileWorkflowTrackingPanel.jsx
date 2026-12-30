import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, Spin } from 'antd'
import { recordActionIcons } from '../../components/business-list/recordActionIcons.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import MobileListSearch from '@/common/components/navigation/MobileListSearch'
import MobileListContinuation from '@/common/components/navigation/MobileListContinuation.jsx'
import HorizontalScroll from '@/common/components/scroll/HorizontalScroll'
import { isReadAccessDenied } from '@/common/consts/errorCodes'
import BusinessStatusFilter from '../../components/business-list/BusinessStatusFilter.jsx'
import { resolveBusinessStatusCounts } from '../../utils/businessStatusCounts.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { message } from '@/common/utils/antdApp'
import { listWorkflowTracking } from '../../api/workflowApi.mjs'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator'
import BusinessCard from '@/common/components/layout/BusinessCard.jsx'
import WorkflowTrackingDrawer from '../../components/workflow/WorkflowTrackingDrawer.jsx'
import {
  trackingEntryLabel,
  WorkflowTrackingDocument,
  WorkflowTrackingProgress,
} from '../../components/workflow/WorkflowTrackingListItem.jsx'
import { WorkflowTrackingAttentionFilter } from '../../components/workflow/WorkflowTrackingQuickFilters.jsx'
import {
  TRACKING_STATUS_OPTIONS,
  TRACKING_ROLE_OPTIONS,
  TRACKING_ATTENTION_OPTIONS,
} from '../../utils/workflowTrackingFilters.mjs'
import { WORKFLOW_TASKS_CHANGED } from '../../utils/workflowTaskChanges.mjs'
import {
  MOBILE_TRACKING_PAGE_SIZE,
  MOBILE_TRACKING_HISTORY_KEY,
  readMobileTrackingState,
  normalizeMobileTrackingQuery,
  mergeMobileTrackingItems,
} from '../utils/mobileWorkflowTracking.mjs'
import MobileFilterPopover from './MobileFilterPopover.jsx'
import MobileFilterChoices from './MobileFilterChoices.jsx'
import MobileTaskPullRefresh from './MobileTaskPullRefresh.jsx'
import MobileScrollEdge from './MobileScrollEdge.jsx'
import { usePageLoadFeedback } from '../../components/PageLoadFeedback.jsx'
import '../mobileWorkflowTracking.css'

const trackingItemKey = (entry) => `${entry.kind}:${entry.id}`

export default function MobileWorkflowTrackingPanel({ accessScope, source, ...props }) {
  const scopeKey = `${accessScope}|source:${source.source_type}:${source.source_id}`
  return (
    <MobileTrackingContent
      key={scopeKey}
      {...props}
      accessScope={scopeKey}
      source={source}
    />
  )
}

function MobileTrackingContent({
  accessScope,
  scrollContainerRef,
  onOpenTask,
  source,
  searchTarget,
  coveredByDetail,
}) {
  const [state, setState] = useState(() =>
    readMobileTrackingState(window.history.state, accessScope)
  )
  const [result, setResult] = useState(null)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [searchFiltersOpen, setSearchFiltersOpen] = useState(false)
  const filterTriggerRef = useRef(null)
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(false)
  const stateRef = useRef(state)
  const resultRef = useRef(result)
  const appendPending = useRef(false)
  const restoreScroll = useRef(true)
  const returnEntry = useRef(
    state.selection ? `${state.selection.kind}:${state.selection.id}` : ''
  )
  const focusAfterClose = useRef(false)
  const position = useRef(state.scopes.visible.scrollTop)
  const begin = useLatestRequestCoordinator()
  stateRef.current = state
  resultRef.current = result
  const { query } = state.scopes.visible
  const paramsKey = JSON.stringify({ scope: 'visible', record_type: 'flow', ...query, ...source })
  const key = JSON.stringify([accessScope, paramsKey, revision])

  const remember = useCallback((next = stateRef.current, push = false) => {
    const snapshot = {
      ...next,
      scopes: { visible: { ...next.scopes.visible, scrollTop: position.current } },
    }
    window.history[push ? 'pushState' : 'replaceState'](
      { ...window.history.state, [MOBILE_TRACKING_HISTORY_KEY]: snapshot },
      ''
    )
  }, [])

  const updateQuery = (changes) => {
    restoreScroll.current = false
    position.current = 0
    scrollContainerRef.current?.scrollTo({ top: 0 })
    setState((current) => ({
      ...current,
      scopes: {
        visible: {
          query: normalizeMobileTrackingQuery({
            ...current.scopes.visible.query,
            ...changes,
          }),
          scrollTop: 0,
          loadedCount: MOBILE_TRACKING_PAGE_SIZE,
        },
      },
    }))
  }

  const load = useCallback(
    async ({ append = false, showRefreshFeedback = false } = {}) => {
      const current = resultRef.current?.key === key ? resultRef.current : null
      if (
        append &&
        (appendPending.current ||
          !current ||
          current.nextOffset >= current.total)
      )
        { return }
      const request = begin('mobile-tracking')
      appendPending.current = append
      setLoading(true)
      try {
        const params = JSON.parse(paramsKey)
        const target = append
          ? 0
          : stateRef.current.scopes.visible.loadedCount
        let items = append ? current.items : []
        let offset = append ? current.nextOffset : 0
        let total = current?.total || 0
        let statusCounts = null
        do {
          const page = await listWorkflowTracking(
            { ...params, limit: MOBILE_TRACKING_PAGE_SIZE, offset },
            { signal: request.signal }
          )
          if (!request.isCurrent()) return
          items = mergeMobileTrackingItems(items, page.items)
          offset += page.items.length
          total = page.total
          statusCounts = resolveBusinessStatusCounts(page)
          if (!page.items.length) {
            offset = total
            break
          }
        } while (!append && offset < target && offset < total)
        setResult({
          key,
          items,
          nextOffset: offset,
          total,
          statusCounts,
          updatedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        })
        if (showRefreshFeedback)
          { message.success({
            key: 'mobile-tracking-refresh',
            content: '任务进度已刷新',
          }) }
        setState((value) => ({
          ...value,
          scopes: {
            visible: {
              ...value.scopes.visible,
              loadedCount: Math.max(MOBILE_TRACKING_PAGE_SIZE, offset),
            },
          },
        }))
      } catch (error) {
        if (request.isCurrent()) {
          const feedback = getActionErrorMessage(
            error,
            '任务进度加载失败，请重试'
          )
          const denied = isReadAccessDenied(error)
          if (denied) {
            position.current = 0
            restoreScroll.current = true
            setState((value) => ({
              ...value,
              selection: null,
              detailEntry: false,
              scopes: {
                visible: {
                  ...value.scopes.visible,
                  scrollTop: 0,
                  loadedCount: MOBILE_TRACKING_PAGE_SIZE,
                },
              },
            }))
          }
          setResult(
            append && !denied
              ? { ...current, appendError: feedback }
              : current?.items.length && !denied
                ? { ...current, refreshError: feedback }
                : { key, error: feedback, denied, items: [], total: 0, nextOffset: 0 }
          )
        }
      } finally {
        if (request.isCurrent()) {
          appendPending.current = false
          setLoading(false)
          request.finish()
        }
      }
    },
    [begin, key, paramsKey]
  )

  useEffect(() => {
    load()
    return () => {
      const request = begin('mobile-tracking')
      request.finish()
    }
  }, [begin, load])
  useEffect(() => {
    remember(state)
  }, [remember, state])
  useEffect(() => {
    const restore = () => {
      const next = readMobileTrackingState(window.history.state, accessScope)
      position.current = next.scopes.visible.scrollTop
      restoreScroll.current = true
      setFiltersOpen(false)
      setState(next)
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [accessScope])
  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1)
    window.addEventListener(WORKFLOW_TASKS_CHANGED, refresh)
    return () => window.removeEventListener(WORKFLOW_TASKS_CHANGED, refresh)
  }, [])
  useEffect(() => {
    const scroll = scrollContainerRef.current
    const saveScroll = () => {
      if (restoreScroll.current) return
      position.current = scroll?.scrollTop || 0
      remember()
    }
    scroll?.addEventListener('scroll', saveScroll, { passive: true })
    return () => scroll?.removeEventListener('scroll', saveScroll)
  }, [remember, scrollContainerRef])
  const current = result?.key === key ? result : null
  const loadFeedback = usePageLoadFeedback({
    error: current?.error || current?.refreshError || current?.appendError,
    retry: () =>
      load({
        append: Boolean(
          current?.appendError && !current?.error && !current?.refreshError
        ),
      }),
    enabled: !state.selection,
  })
  const restoreCardFocus = useCallback(() => {
    if (!focusAfterClose.current || stateRef.current.selection) return
    const card = scrollContainerRef.current?.querySelector(
      `[data-mobile-tracking-entry="${returnEntry.current}"] .erp-business-card__open`
    )
    if (!card) return
    card.focus({ preventScroll: true })
    focusAfterClose.current = false
  }, [scrollContainerRef])
  useEffect(() => {
    restoreCardFocus()
  }, [current, restoreCardFocus])
  useEffect(() => {
    if (!current || current.error || !restoreScroll.current) return
    scrollContainerRef.current?.scrollTo({ top: position.current })
    restoreScroll.current = false
  }, [current, scrollContainerRef])

  const select = (entry) => {
    if (entry) returnEntry.current = `${entry.kind}:${entry.id}`
    if (!entry && stateRef.current.detailEntry) {
      window.history.back()
      return
    }
    const next = {
      ...stateRef.current,
      selection: entry ? { kind: entry.kind, id: entry.id } : null,
      detailEntry: Boolean(entry),
      journeyStep: null,
      detailReturnScroll: null,
    }
    remember(next, Boolean(entry) && !stateRef.current.selection)
    setState(next)
  }
  const role = query.owner_role_key && TRACKING_ROLE_OPTIONS.find(({ value }) => value === query.owner_role_key)
  const filterSummary = role ? [`当前岗位：${role.label}`] : []
  const completed = query.status === 'completed'
  const renderEntry = (entry, keyword) => (
    <BusinessCard
      mobile
      key={trackingItemKey(entry)}
      label={trackingEntryLabel(entry)}
      openButtonProps={{ 'aria-haspopup': 'dialog' }}
      data-mobile-tracking-entry={trackingItemKey(entry)}
      onOpen={() => select(entry)}
    >
      <WorkflowTrackingDocument entry={entry} keyword={keyword} copyable={false} />
      <BusinessCard.Footer>
        <WorkflowTrackingProgress entry={entry} />
      </BusinessCard.Footer>
    </BusinessCard>
  )

  return (
    <section className="mobile-workflow-tracking" aria-label="流程跟踪">
      <div className="mobile-workflow-tracking-controls">
        <MobileListSearch
          disabled={Boolean(state.selection)}
          triggerContainer={searchTarget}
          aria-label="搜索流转记录"
          placeholder="单号/任务"
          searchHint="可搜索：单号、任务、产品、款号"
          getItemKey={trackingItemKey}
          browseFilters={query}
          scope={(filters) => [
            '流程进度',
            '当前单据',
            TRACKING_STATUS_OPTIONS.find(({ value }) => value && value === filters.status)?.label,
            TRACKING_ATTENTION_OPTIONS.find(({ value }) => value && value === filters.attention)?.label,
            TRACKING_ROLE_OPTIONS.find(({ value }) => value && value === filters.owner_role_key)?.label,
          ].filter(Boolean).join(' · ')}
          onOpen={() => {
            position.current = scrollContainerRef.current?.scrollTop ?? 0
            remember()
            setFiltersOpen(false)
            setSearchFiltersOpen(false)
          }}
          renderShortcuts={(filters, onChange) => (
            <>
              <WorkflowTrackingAttentionFilter
                value={filters.attention}
                disabled={filters.status === 'completed'}
                onChange={(attention) => onChange({ attention })}
              />
              <BusinessStatusFilter
                aria-label="流转状态"
                allLabel="全部状态"
                showCounts={false}
                value={filters.status}
                options={TRACKING_STATUS_OPTIONS}
                onChange={(status) => onChange((previous) => ({
                  ...previous,
                  ...normalizeMobileTrackingQuery({ ...previous, status }),
                }))}
              />
            </>
          )}
          renderFilters={(filters, onChange) => {
            const selected = TRACKING_ROLE_OPTIONS.find(({ value }) => value && value === filters.owner_role_key)
            return (
              <MobileFilterPopover
                compact
                contextLabel="流程"
                title="流转筛选"
                open={searchFiltersOpen}
                onOpenChange={setSearchFiltersOpen}
                count={selected ? 1 : 0}
                summary={selected ? [`当前岗位：${selected.label}`] : []}
                onReset={() => onChange({ owner_role_key: '' })}
              >
                <MobileFilterChoices
                  label="当前岗位"
                  value={filters.owner_role_key}
                  disabled={filters.status === 'completed'}
                  options={TRACKING_ROLE_OPTIONS}
                  onChange={(owner_role_key) => onChange({ owner_role_key })}
                />
              </MobileFilterPopover>
            )
          }}
          loadPage={async ({ keyword, filters, cursor = 0, signal }) => {
            const page = await listWorkflowTracking({
              scope: 'visible',
              record_type: 'flow',
              ...normalizeMobileTrackingQuery({ ...filters, keyword }),
              ...source,
              limit: MOBILE_TRACKING_PAGE_SIZE,
              offset: cursor,
            }, { signal })
            const nextOffset = cursor + page.items.length
            return {
              items: page.items,
              total: page.total,
              nextCursor: page.items.length && nextOffset < page.total ? nextOffset : null,
            }
          }}
          renderPage={({ items }, keyword) => (
            <div className="mobile-workflow-tracking mobile-workflow-tracking-list">{items.map((entry) => renderEntry(entry, keyword))}</div>
          )}
        />
        <div className="mobile-workflow-tracking-query erp-mobile-action-row">
          <strong>当前单据的流转记录</strong>
          <MobileFilterPopover
            compact
            contextLabel="流程"
            title="流转筛选"
            open={filtersOpen}
            onOpenChange={setFiltersOpen}
            count={filterSummary.length}
            summary={filterSummary}
            triggerRef={filterTriggerRef}
            onReset={() => updateQuery({ owner_role_key: '' })}
          >
            <MobileFilterChoices
              label="当前岗位"
              value={query.owner_role_key}
              disabled={completed}
              options={TRACKING_ROLE_OPTIONS}
              onChange={(owner_role_key) => updateQuery({ owner_role_key })}
            />
          </MobileFilterPopover>
        </div>
        <div className="mobile-workflow-tracking-status erp-mobile-action-row">
          <WorkflowTrackingAttentionFilter value={query.attention} disabled={completed} onChange={(attention) => updateQuery({ attention })} />
          <HorizontalScroll className="mobile-workflow-tracking-status-scroll">
            <BusinessStatusFilter
              removable
              aria-label="流转状态"
              allLabel="全部状态"
              value={query.status}
              options={TRACKING_STATUS_OPTIONS}
              counts={
                current?.error || current?.refreshError
                  ? null
                  : current?.statusCounts
              }
              loading={!current || (loading && !appendPending.current)}
              onChange={(status) => updateQuery({ status })}
            />
          </HorizontalScroll>
        </div>
        <MobileScrollEdge scrollContainerRef={scrollContainerRef} />
      </div>
      <MobileTaskPullRefresh
        key={paramsKey}
        scrollContainerRef={scrollContainerRef}
        enabled={!filtersOpen && !state.selection}
        busy={loading}
        onRefresh={load}
        lastUpdated={current?.updatedAt}
      />
      {loadFeedback.visible && (current.error || current.refreshError) && (
        <Alert
          type="error"
          showIcon
          message={current.error || current.refreshError}
          action={
            <Button
              className="erp-icon-action"
              icon={recordActionIcons.reload}
              loading={loading || loadFeedback.retrying}
              onClick={loadFeedback.retry}
            >
              重新读取
            </Button>
          }
        />
      )}
      {!current ? (
        <Spin tip="正在读取任务进度">
          <div className="erp-workflow-tracking-loading" />
        </Spin>
      ) : current.error ? null : (
        <>
          <div className="mobile-workflow-tracking-list">
            {current.items.map((entry) => renderEntry(entry))}
          </div>
          {!current.items.length && (
            <Empty
              description={
                Object.values(query).some(Boolean)
                  ? '当前筛选下没有匹配记录'
                  : '当前单据暂无可见流转记录'
              }
            />
          )}
          <MobileListContinuation
            scrollRef={scrollContainerRef}
            active={!coveredByDetail && !state.selection && !current.refreshError && (!current.appendError || loadFeedback.visible)}
            waiting={loading || loadFeedback.retrying}
            loading={loading && appendPending.current}
            loaded={current.items.length}
            total={current.total}
            batchSize={MOBILE_TRACKING_PAGE_SIZE}
            hasMore={current.nextOffset < current.total}
            error={loadFeedback.visible && !current.refreshError ? current.appendError : ''}
            onMore={() => load({ append: true })}
            onRetry={loadFeedback.retry}
          />
        </>
      )}
      <WorkflowTrackingDrawer
        mobile
        trackingRef={current?.denied ? null : state.selection}
        open={Boolean(state.selection) && !coveredByDetail && !current?.denied}
        suspended={coveredByDetail}
        journeyStep={state.journeyStep}
        detailReturnScroll={state.detailReturnScroll}
        onJourneyStepChange={(journeyStep) => setState((current) => ({ ...current, journeyStep }))}
        onClose={() => select(null)}
        onOpenTask={(task, detailReturnScroll) => {
          remember({ ...stateRef.current, detailReturnScroll })
          onOpenTask(task.id)
        }}
        refreshKey={revision}
        onAfterClose={() => {
          focusAfterClose.current = true
          // 面板先恢复其默认焦点，再回到本次流转记录的卡片。
          requestAnimationFrame(restoreCardFocus)
        }}
      />
    </section>
  )
}
