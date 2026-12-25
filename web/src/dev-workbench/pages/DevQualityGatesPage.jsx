import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import { Alert, Button, Space, Typography } from 'antd'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import DevEvidenceNavigation from '../components/DevEvidenceNavigation.jsx'
import DevPageHeader, { DevPageRefresh } from '../components/DevPageHeader.jsx'
import DevPageNav, { useDevWorkspaceNavigation } from '../components/DevPageNav.jsx'
import { DevQualityChecksNavigation } from '../components/DevCiNavigation.jsx'
import { WorkbenchSurface, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import { useDevTestingMobileNavigation } from '../components/DevTestingMobileNavigation.jsx'
import DevTestingEnvironment from '../components/DevTestingEnvironment.jsx'
import {
  DEFAULT_VIEW,
  DEV_QUALITY_GATE_ACTIVE_STATUSES,
  selectGateRules,
  DEV_QUALITY_GATE_GAP_RANGES,
  DEV_QUALITY_GATE_GAP_RISKS,
  getQualityGateViewGroup,
  getQualityGateEnvironment,
  buildQualityGateViewSearch,
  createDevQualityGateClient,
  parseQualityGateSearch,
  selectDisplayedQualityGateOperation,
} from '../config/devQualityGates.mjs'
import { ContextStrip } from '../components/quality-gates/QualityGateContextStrip.jsx'
import { RunView } from '../components/quality-gates/QualityGateRunView.jsx'
import {
  GovernanceFilters,
  GovernanceView,
  GapsView,
} from '../components/quality-gates/QualityGateGovernanceViews.jsx'

import QualityGateRulesView from '../components/quality-gates/QualityGateRulesView.jsx'

const { Title } = Typography

const POLL_INTERVAL_MS = 1500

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
  const { menuTrigger, menuPanel } = useDevTestingMobileNavigation()
  const client = useMemo(() => createDevQualityGateClient(), [])
  const titleRef = useRef(null)
  const readingReturnFocus = useRef(location.state?.flowRestoreFrame?.focus)
  const initialFocusDone = useRef(false)
  const summaryRequestRef = useRef(0)
  const viewRequestRef = useRef(0)
  const [summary, setSummary] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [summaryError, setSummaryError] = useState('')
  const [viewState, setViewState] = useState({
    view: DEFAULT_VIEW,
    ...EMPTY_ASYNC_VIEW_STATE,
  })
  const [viewRefresh, setViewRefresh] = useState(0)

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
  const run = activeView === 'run'
  const reading = useDevWorkspaceNavigation()?.reading
  const checks = activeView === 'checks'
  const gaps = activeView === 'gaps'
  const needsSummary = parsed.valid && (run || checks)
  const standalone = Boolean(import.meta.env.PLUSH_STANDALONE_WORKBENCH)
  const viewKey = JSON.stringify([activeView, parsed.values.filter, parsed.values.q, parsed.values.range, parsed.values.risk])
  const activeViewState =
    viewState.key === viewKey
      ? viewState
      : parsed.valid && (checks || gaps)
        ? LOADING_ASYNC_VIEW_STATE
        : EMPTY_ASYNC_VIEW_STATE
  const riskKey = gaps && location.hash.startsWith('#quality-risk-')
    ? location.hash.slice('#quality-risk-'.length)
    : location.state?.qualityRisk

  useEffect(() => {
    if (readingReturnFocus.current || initialFocusDone.current) return undefined
    const risk = gaps && riskKey
    if (risk && activeViewState.loading) return undefined
    const frame = window.requestAnimationFrame(() => {
      initialFocusDone.current = true
      const detail = risk && document.getElementById(`quality-risk-${risk}`)
      if (detail) {
        detail.focus({ preventScroll: true })
        detail.scrollIntoView({ block: 'nearest' })
      } else titleRef.current?.focus()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [gaps, riskKey, location.key, activeViewState.loading])

  useEffect(() => {
    const search = parsed.canonicalSearch
    if (search && window.location.pathname === location.pathname) setSearchParams(search, { replace: true, state: location.state })
  }, [location.pathname, location.state, parsed.canonicalSearch, setSearchParams])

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
        setSummaryError('质量门禁状态暂时不可用，请确认当前控制台服务。')
        return null
      } finally {
        if (summaryRequestRef.current === requestId) {
          setRefreshing(false)
        }
      }
    },
    [client]
  )

  useEffect(() => {
    if (!needsSummary) return undefined
    const controller = new AbortController()
    loadSummary({ quiet: true, signal: controller.signal })
    return () => {
      controller.abort()
      summaryRequestRef.current += 1
    }
  }, [loadSummary, needsSummary])

  const currentOperation = summary?.currentOperation
  const polling = Boolean(
    needsSummary && currentOperation &&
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
    if (!parsed.valid || (!checks && !gaps)) {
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
      checks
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
    checks,
    gaps,
    client,
    parsed.valid,
    parsed.values.filter,
    parsed.values.q,
    parsed.values.range,
    parsed.values.risk,
    viewRefresh,
    viewKey,
  ])

  const updateViewValues = useCallback(
    (values) => {
      const nextValues = { ...parsed.values, ...values }
      const nextSearch = buildQualityGateViewSearch(activeView, nextValues)
      const nextState = { ...location.state }
      if (activeView === 'gaps') {
        delete nextState.qualityGate
        delete nextState.qualityRisk
      }
      setSearchParams(new URLSearchParams(nextSearch.slice(1)), { state: nextState })
    },
    [activeView, location.state, parsed.values, setSearchParams]
  )

  const refresh = useCallback(async () => {
    if (checks || gaps) setViewRefresh((value) => value + 1)
    if (needsSummary) await loadSummary()
  }, [checks, gaps, needsSummary, loadSummary])

  const displayedOperation = selectDisplayedQualityGateOperation(summary, {
    operationId: parsed.values.operation,
    profile: parsed.values.profile,
  })
  const environment = getQualityGateEnvironment(activeView, standalone)
  const contextStrip = (
    <ContextStrip
      summary={summary}
      status={summary?.status}
      view={activeView}
      summaryError={summaryError}
      standalone={standalone}
      flat={run && !standalone}
      environment={environment}
      refreshing={refreshing}
    />
  )

  const filters = {
    values: parsed.values,
    onSearch: (q) => updateViewValues({ q }),
    onFilter: (filter) => updateViewValues({ filter }),
  }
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
                {run ? '执行与证据' : gaps || checks ? '改动核对' : '质量门禁'}
              </Title>
            </Space>
          </div>
        }
      >
        {parsed.valid && (needsSummary || gaps) && (
          <DevPageRefresh label="刷新门禁状态" loading={(!gaps && refreshing) || activeViewState.loading} onClick={refresh} />
        )}
      </DevPageHeader>

      <main className="erp-dev-quality-shell">
        {run && !reading ? (
          <WorkbenchToolbar surface tools={<DevTestingEnvironment compact context={environment} />}>
            <DevEvidenceNavigation idPrefix="testing-archive" sections={[{ value: 'directory', label: '旧版归档' }]} value="quality-gates" />
          </WorkbenchToolbar>
        ) : checks ? (
          <WorkbenchSurface kind="operations">
            <WorkbenchToolbar tools={contextStrip}>
              <DevQualityChecksNavigation
                value={activeGroup}
                onChange={(group) => {
                  if (group === 'closeout') navigate('/__dev/testing?view=closeout', { state: location.state })
                }}
                disabled={!parsed.valid}
              />
            </WorkbenchToolbar>
            {parsed.valid && <GovernanceFilters {...filters} />}
          </WorkbenchSurface>
        ) : null}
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
          id={run ? 'testing-archive-panel-quality-gates' : `quality-gates-group-panel-${activeGroup}`}
          role={(run && !reading) || checks ? 'tabpanel' : undefined}
          aria-labelledby={run && !reading ? 'testing-archive-tab-quality-gates' : checks ? `quality-gates-group-tab-${activeGroup}` : undefined}
        >
          <section className="erp-dev-quality-content" aria-busy={activeViewState.loading}>
            <div id={`quality-gates-panel-${activeView}`}>
              {parsed.valid && activeView === 'run' ? (
                <WorkbenchSurface className="erp-workbench-stack">
                  {contextStrip}
                  {standalone ? <Alert type="info" showIcon message="完整测试由 GitLab CI 执行。此处只读服务端诊断历史。" /> : null}
                  <RunView
                    key={parsed.values.operation || 'summary'}
                    stale={Boolean(summaryError)}
                    requestedId={parsed.values.operation}
                    reading={reading}
                    summary={summary}
                    operation={displayedOperation}
                    standalone={standalone}
                  />
                </WorkbenchSurface>
              ) : null}
              {parsed.valid && activeView === 'governance' ? (
                <QualityGateRulesView active filters={<GovernanceFilters catalog {...filters} />} guide={parsed.values.guide} onGuide={(guide) => updateViewValues({ guide })}>
                  <GovernanceView
                    catalog
                    data={{ rows: selectGateRules(parsed.values) }}
                    {...filters}
                  />
                </QualityGateRulesView>
              ) : null}
              {parsed.valid && checks ? (
                <WorkbenchSurface>
                  <GovernanceView
                    data={activeViewState.data}
                    loading={activeViewState.loading}
                    error={activeViewState.error}
                    onRetry={refresh}
                    {...filters}
                  />
                </WorkbenchSurface>
              ) : null}
              {parsed.valid && activeView === 'gaps' ? (
                <GapsView
                  selectedKey={riskKey}
                  gateKey={location.state?.qualityGate}
                  onSelect={(key, gate) => {
                    // 等地址对应的唯一详情挂载后再归还焦点。
                    readingReturnFocus.current = null
                    initialFocusDone.current = false
                    navigate({ search: location.search, hash: `#quality-risk-${key}` }, { state: { ...location.state, qualityRisk: key, qualityGate: gate }, replace: true, preventScrollReset: true })
                  }}
                  tools={<DevTestingEnvironment compact context={environment} />}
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
      {menuPanel}
    </div>
  )
}
