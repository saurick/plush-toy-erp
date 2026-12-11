import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ReloadOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import { Alert, Button, Space, Typography } from 'antd'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { message, modal } from '@/common/utils/antdApp'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import { DevQualityChecksNavigation } from '../components/DevCiNavigation.jsx'
import { WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import { useDevTestingMobileNavigation } from '../components/DevTestingMobileNavigation.jsx'
import DevTaskNav from '../components/DevTaskNav.jsx'
import DevTestingEnvironment from '../components/DevTestingEnvironment.jsx'
import {
  DEFAULT_VIEW,
  DEV_QUALITY_GATE_ACTIVE_STATUSES,
  DEV_QUALITY_GATE_GOVERNANCE_FILTERS,
  DEV_QUALITY_GATE_GAP_RANGES,
  DEV_QUALITY_GATE_GAP_RISKS,
  DEV_QUALITY_GATE_PROFILES,
  WORKSPACE_VIEW_ITEMS,
  getQualityGateViewGroup,
  getQualityGateEnvironment,
  buildQualityGateViewSearch,
  createDevQualityGateClient,
  createQualityGateIdempotencyKey,
  parseQualityGateSearch,
  selectDisplayedQualityGateOperation,
} from '../config/devQualityGates.mjs'
import {
  PROFILE_LABELS,
  mergeOperationIntoSummary,
  qualityGateViewStatus,
} from '../config/qualityGatePresentation.mjs'
import { ContextStrip } from '../components/quality-gates/QualityGateContextStrip.jsx'
import { ServerCiEvidencePanel } from '../components/quality-gates/ServerCiEvidencePanel.jsx'
import {
  LocalDiagnosticsActions,
  RunView,
} from '../components/quality-gates/QualityGateRunView.jsx'
import {
  GovernanceView,
  GapsView,
} from '../components/quality-gates/QualityGateGovernanceViews.jsx'

import QualityGateRulesView from '../components/quality-gates/QualityGateRulesView.jsx'

const { Title } = Typography

const POLL_INTERVAL_MS = 1500

const EMPTY_VIEW_STATE = Object.freeze({
  server: Object.freeze({}),
  run: Object.freeze({ profile: '', operation: '' }),
  governance: Object.freeze({ q: '', filter: 'relevant', guide: 'catalog' }),
  gaps: Object.freeze({ range: 'current', risk: 'all' }),
})

const EMPTY_ASYNC_VIEW_STATE = Object.freeze({
  data: null,
  loading: false,
  error: '',
})
const LOADING_ASYNC_VIEW_STATE = Object.freeze({ ...EMPTY_ASYNC_VIEW_STATE, loading: true })

export default function DevQualityGatesPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { menuTrigger, menuDrawer } = useDevTestingMobileNavigation()
  const client = useMemo(() => createDevQualityGateClient(), [])
  const titleRef = useRef(null)
  const readingReturnFocus = useRef(location.state?.flowRestoreFrame?.focus)
  const cancelButtonRef = useRef(null)
  const lastWorkspaceView = useRef('run')
  const viewValuesRef = useRef({
    server: { ...EMPTY_VIEW_STATE.server },
    run: { ...EMPTY_VIEW_STATE.run },
    governance: { ...EMPTY_VIEW_STATE.governance },
    gaps: { ...EMPTY_VIEW_STATE.gaps },
  })
  const summaryRequestRef = useRef(0)
  const viewRequestRef = useRef(0)
  const idempotencyRef = useRef(new Map())
  const mutationRef = useRef(false)
  const [summary, setSummary] = useState(null)
  const [initialLoading, setInitialLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [summaryError, setSummaryError] = useState('')
  const [viewState, setViewState] = useState({
    view: DEFAULT_VIEW,
    ...EMPTY_ASYNC_VIEW_STATE,
  })
  const [viewRefresh, setViewRefresh] = useState(0)
  const [actionProfile, setActionProfile] = useState('')

  const operationIds = useMemo(
    () => summary?.operations?.map((operation) => operation.id) || null,
    [summary?.operations]
  )
  const parsed = useMemo(
    () => parseQualityGateSearch(searchParams, { operationIds }),
    [operationIds, searchParams]
  )
  const activeView = parsed.view
  const activeGroup = getQualityGateViewGroup(activeView)
  const standalone = Boolean(import.meta.env.PLUSH_STANDALONE_WORKBENCH)
  const viewKey = JSON.stringify([activeView, parsed.values.filter, parsed.values.q, parsed.values.range, parsed.values.risk])
  const activeViewState =
    viewState.key === viewKey
      ? viewState
      : parsed.valid && (activeView === 'governance' || activeView === 'gaps')
        ? LOADING_ASYNC_VIEW_STATE
        : EMPTY_ASYNC_VIEW_STATE
  const governanceState = activeView === 'governance' ? activeViewState : EMPTY_ASYNC_VIEW_STATE
  const governanceValues = activeView === 'governance' ? parsed.values : viewValuesRef.current.governance

  useEffect(() => {
    if (readingReturnFocus.current) return undefined
    const frame = window.requestAnimationFrame(() => titleRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    if (!parsed.valid) return
    if (getQualityGateViewGroup(activeView) === 'workspace') {
      lastWorkspaceView.current = activeView
    }
    viewValuesRef.current[activeView] = {
      ...viewValuesRef.current[activeView],
      ...parsed.values,
    }
  }, [activeView, parsed.valid, parsed.values])

  useEffect(() => {
    if (!parsed.valid) return
    const search = parsed.canonicalSearch || (parsed.canonicalMissingView && buildQualityGateViewSearch(DEFAULT_VIEW))
    if (search && window.location.pathname === location.pathname) setSearchParams(search, { replace: true, state: location.state })
  }, [location.pathname, location.state, parsed.canonicalMissingView, parsed.canonicalSearch, parsed.valid, setSearchParams])

  const loadSummary = useCallback(
    async ({ quiet = false, signal } = {}) => {
      const requestId = summaryRequestRef.current + 1
      summaryRequestRef.current = requestId
      if (!quiet) setRefreshing(true)
      try {
        const next = await client.summary({ signal })
        if (summaryRequestRef.current !== requestId) return null
        setSummary(next)
        setSummaryError('')
        return next
      } catch (error) {
        if (
          error?.name === 'AbortError' ||
          summaryRequestRef.current !== requestId
        ) {
          return null
        }
        setSummaryError('质量门禁状态暂时不可用，请确认当前工作台服务。')
        return null
      } finally {
        if (summaryRequestRef.current === requestId) {
          setInitialLoading(false)
          setRefreshing(false)
        }
      }
    },
    [client]
  )

  useEffect(() => {
    const controller = new AbortController()
    loadSummary({ quiet: true, signal: controller.signal })
    return () => controller.abort()
  }, [loadSummary])

  const currentOperation = summary?.currentOperation
  const polling = Boolean(
    currentOperation &&
    DEV_QUALITY_GATE_ACTIVE_STATUSES.includes(currentOperation.status)
  )
  useEffect(() => {
    if (!polling) return undefined
    let pending = false
    let controller = null
    const timer = window.setInterval(() => {
      if (pending) return
      pending = true
      controller = new AbortController()
      loadSummary({ quiet: true, signal: controller.signal }).finally(() => {
        pending = false
        controller = null
      })
    }, POLL_INTERVAL_MS)
    return () => {
      window.clearInterval(timer)
      controller?.abort()
    }
  }, [loadSummary, polling])

  useEffect(() => {
    if (!parsed.valid || ['server', 'run'].includes(activeView)) {
      viewRequestRef.current += 1
      setViewState({
        view: activeView,
        ...EMPTY_ASYNC_VIEW_STATE,
      })
      return undefined
    }
    const controller = new AbortController()
    const requestId = viewRequestRef.current + 1
    viewRequestRef.current = requestId
    setViewState((current) => ({
      view: activeView,
      key: viewKey,
      data: current.key === viewKey ? current.data : null,
      loading: true,
      error: '',
    }))
    const request =
      activeView === 'governance'
        ? client.governance({
            filter: parsed.values.filter,
            q: parsed.values.q,
            signal: controller.signal,
          })
        : client.gaps({
            range: parsed.values.range,
            risk: parsed.values.risk,
            signal: controller.signal,
          })
    request
      .then((data) => {
        if (viewRequestRef.current !== requestId) return
        setViewState((current) =>
          current.view === activeView ? { ...current, data } : current
        )
      })
      .catch((error) => {
        if (
          error?.name === 'AbortError' ||
          viewRequestRef.current !== requestId
        ) {
          return
        }
        setViewState((current) =>
          current.view === activeView
            ? {
                ...current,
                error: '当前视图暂时不可用；不会使用旧请求结果覆盖本页。',
              }
            : current
        )
      })
      .finally(() => {
        if (viewRequestRef.current !== requestId) return
        setViewState((current) =>
          current.view === activeView ? { ...current, loading: false } : current
        )
      })
    return () => controller.abort()
  }, [
    activeView,
    client,
    parsed.valid,
    parsed.values.filter,
    parsed.values.q,
    parsed.values.range,
    parsed.values.risk,
    viewRefresh,
    viewKey,
  ])

  const selectView = useCallback(
    (nextView) => {
      if (nextView === activeView) return
      const values =
        viewValuesRef.current[nextView] || EMPTY_VIEW_STATE[nextView]
      const nextSearch = buildQualityGateViewSearch(nextView, values)
      setSearchParams(new URLSearchParams(nextSearch.slice(1)), { state: location.state })
    },
    [activeView, location.state, setSearchParams]
  )

  const updateViewValues = useCallback(
    (values) => {
      const nextValues = { ...parsed.values, ...values }
      viewValuesRef.current[activeView] = nextValues
      const nextSearch = buildQualityGateViewSearch(activeView, nextValues)
      setSearchParams(new URLSearchParams(nextSearch.slice(1)), { state: location.state })
    },
    [activeView, location.state, parsed.values, setSearchParams]
  )

  const refresh = useCallback(async () => {
    if (['governance', 'gaps'].includes(activeView)) {
      setViewRefresh((value) => value + 1)
    }
    await loadSummary()
  }, [activeView, loadSummary])

  const start = useCallback(
    async (profile) => {
      if (
        mutationRef.current ||
        !parsed.valid ||
        !DEV_QUALITY_GATE_PROFILES.includes(profile)
      ) {
        return
      }
      mutationRef.current = true
      setActionProfile(profile)
      let idempotencyKey = idempotencyRef.current.get(profile)
      if (!idempotencyKey) {
        idempotencyKey = createQualityGateIdempotencyKey(profile)
        idempotencyRef.current.set(profile, idempotencyKey)
      }
      try {
        const result = await client.start(profile, idempotencyKey)
        idempotencyRef.current.delete(profile)
        setSummary((current) =>
          mergeOperationIntoSummary(current, result.operation)
        )
        updateViewValues({ profile, operation: result.operation.id })
        message.success(
          result.reused
            ? `已恢复${PROFILE_LABELS[profile]}的原运行记录`
            : `${PROFILE_LABELS[profile]}已启动`
        )
        await loadSummary({ quiet: true })
      } catch (error) {
        if (error?.name !== 'AbortError') {
          message.error(
            '质量门禁请求结果尚未确认，请核对当前状态；再次操作将恢复原请求。'
          )
        }
      } finally {
        mutationRef.current = false
        setActionProfile('')
      }
    },
    [client, loadSummary, parsed.valid, updateViewValues]
  )

  const cancel = useCallback(
    (operation) => {
      modal.confirm({
        maskClosable: true,
        centered: true,
        title: '确认取消当前门禁？',
        content:
          '将停止当前测试，并等待一次性数据库、容器、进程和运行锁完成清理。已完成阶段仍会保留，页面不会自动重试。',
        okText: '确认取消',
        okButtonProps: { danger: true },
        cancelText: '继续运行',
        afterClose: () => cancelButtonRef.current?.focus(),
        onOk: async () => {
          if (mutationRef.current) return
          mutationRef.current = true
          try {
            const next = await client.cancel(operation.id)
            setSummary((current) => mergeOperationIntoSummary(current, next))
            message.info('正在停止测试并等待清理读回')
            await loadSummary({ quiet: true })
          } catch {
            message.error('取消请求未完成，请刷新状态后再判断。')
          } finally {
            mutationRef.current = false
          }
        },
      })
    },
    [client, loadSummary]
  )

  const displayedOperation = selectDisplayedQualityGateOperation(summary, {
    operationId: parsed.values.operation,
    profile: parsed.values.profile,
  })
  const busy = summary?.busy?.active || Boolean(actionProfile)
  const canRun = Boolean(
    !import.meta.env.PLUSH_STANDALONE_WORKBENCH &&
    parsed.valid &&
    summary?.environment?.disposableDatabaseReady &&
    !busy &&
    !initialLoading
  )
  const serverRefreshing = activeView === 'server' && refreshing
  const contextError = serverRefreshing ? '' : summaryError
  const displayedStatus = qualityGateViewStatus(
    serverRefreshing ? null : summary,
    activeView,
    contextError
  )
  const contextStrip = (
    <ContextStrip
      summary={summary}
      status={displayedStatus}
      view={activeView}
      summaryError={contextError}
      standalone={standalone}
      flat={activeView === 'run' && !standalone}
    />
  )

  return (
    <div className="erp-dev-quality-gates-page erp-dev-workspace-page erp-dev-tool-page erp-dev-testing-page--local">
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-quality-header"
        title={
          <div>
            <Space align="center" size={10}>
              {menuTrigger}
              <SafetyCertificateOutlined className="erp-dev-quality-header__icon" />
              <Title ref={titleRef} tabIndex={-1} level={1}>
                CI 与门禁
              </Title>
            </Space>
          </div>
        }
        onWorkspaceViewChange={({ search }, active) => {
          if (!active && parsed.valid) selectView(new URLSearchParams(search).get('view'))
          return true
        }}
      />

      <main className="erp-dev-quality-shell erp-dev-testing-surface">
        <WorkbenchToolbar
          className="erp-dev-testing-report-toolbar"
          tools={
            <>
              <Button type="link" onClick={() => selectView(activeGroup === 'governance' ? lastWorkspaceView.current : 'governance')}>
                {activeGroup === 'governance' ? '返回门禁检查' : '查看规则'}
              </Button>
              <Button icon={<ReloadOutlined />} loading={refreshing || activeViewState.loading} onClick={refresh}>
                刷新门禁状态
              </Button>
            </>
          }
        >
          {activeGroup !== 'governance' ? (
            <DevQualityChecksNavigation
              value={activeGroup}
              onChange={(group) => {
                if (group === 'closeout') navigate('/__dev/testing?view=closeout', { state: location.state })
                else selectView(group === 'workspace' ? lastWorkspaceView.current : group)
              }}
              disabled={!parsed.valid}
            />
          ) : null}
        </WorkbenchToolbar>
        {!parsed.valid ? (
          <Alert
            type="warning"
            showIcon
            message="当前质量门禁链接无效或已经过期"
            description={parsed.issues.join('；')}
            action={
              <Button
                onClick={() =>
                  setSearchParams(new URLSearchParams({ view: DEFAULT_VIEW }), {
                    replace: true,
                    state: location.state,
                  })
                }
              >
                清除无效参数
              </Button>
            }
          />
        ) : null}

        <section
          className="erp-dev-quality-group-panel"
          id={`quality-gates-group-panel-${activeGroup}`}
          role={activeGroup === 'governance' ? undefined : 'tabpanel'}
          aria-labelledby={activeGroup === 'governance' ? undefined : `quality-gates-group-tab-${activeGroup}`}
        >
          <div className={`erp-dev-testing-scope${activeGroup === 'workspace' ? ' erp-dev-quality-local-scope' : ''}`}>
            <DevTestingEnvironment compact={activeGroup === 'workspace'} context={getQualityGateEnvironment(activeView, standalone)} />
            <div hidden={activeGroup !== 'workspace'}>
              <DevTaskNav
                idPrefix="quality-gates"
                ariaLabel={standalone ? '服务端检查内容' : '本地检查内容'}
                items={WORKSPACE_VIEW_ITEMS.map(({ value, label }) => ({ value, label: value === 'run' && standalone ? '诊断历史' : label }))}
                value={activeView}
                onChange={selectView}
                disabled={!parsed.valid}
                compact
                className="erp-dev-quality-workspace-tabs"
              />
            </div>
          </div>
          {activeView !== 'run' || standalone ? contextStrip : null}

          <section className="erp-dev-quality-content" aria-busy={activeViewState.loading}>
            <div
              id={`quality-gates-panel-${activeView}`}
              role={activeGroup === 'workspace' ? 'tabpanel' : undefined}
              aria-labelledby={activeGroup === 'workspace' ? `quality-gates-tab-${activeView}` : undefined}
            >
              {parsed.valid && activeView === 'server' ? (
                <ServerCiEvidencePanel
                  inlineHistory
                  showEmptyState={false}
                  stale={serverRefreshing || Boolean(summaryError)}
                  summary={summary}
                />
              ) : null}
              {parsed.valid && activeView === 'run' ? (
                <>
                  {!import.meta.env.PLUSH_STANDALONE_WORKBENCH ? <LocalDiagnosticsActions
                    context={contextStrip}
                    summary={summary}
                    initialLoading={initialLoading}
                    canRun={canRun}
                    actionProfile={actionProfile}
                    profile={parsed.values.profile || 'strict'}
                    onProfileChange={(profile) => updateViewValues({ profile })}
                    onStart={start}
                  /> : <Alert type="info" showIcon message="完整测试由 GitLab CI 执行。此处保留本执行端的诊断历史；本地 full / strict 请在开发机工作台运行。" />}
                  <RunView
                    summary={summary}
                    operation={displayedOperation}
                    previewProfile={parsed.values.profile || 'strict'}
                    actionProfile={actionProfile}
                    onCancel={cancel}
                    cancelButtonRef={cancelButtonRef}
                    standalone={standalone}
                  />
                </>
              ) : null}
              <QualityGateRulesView active={parsed.valid && activeView === 'governance'} guide={governanceValues.guide} onGuide={(guide) => updateViewValues({ guide })}>
                <GovernanceView
                  data={governanceState.data}
                  loading={governanceState.loading}
                  error={governanceState.error}
                  onRetry={refresh}
                  values={governanceValues}
                  onSearch={(q) => updateViewValues({ q })}
                  onFilter={(filter) =>
                    DEV_QUALITY_GATE_GOVERNANCE_FILTERS.includes(filter) &&
                    updateViewValues({ filter })
                  }
                />
              </QualityGateRulesView>
              {parsed.valid && activeView === 'gaps' ? (
                <GapsView
                  data={activeViewState.data}
                  loading={activeViewState.loading}
                  error={activeViewState.error}
                  onRetry={refresh}
                  values={parsed.values}
                  onRange={(range) =>
                    DEV_QUALITY_GATE_GAP_RANGES.includes(range) &&
                    updateViewValues({ range })
                  }
                  onRisk={(risk) =>
                    DEV_QUALITY_GATE_GAP_RISKS.includes(risk) &&
                    updateViewValues({ risk })
                  }
                />
              ) : null}
            </div>
          </section>
        </section>
      </main>
      {menuDrawer}
    </div>
  )
}
