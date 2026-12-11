import React, { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { DownloadOutlined } from '@ant-design/icons'
import { Button, Tag, Typography } from 'antd'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { downloadCSVRows } from '@/erp/utils/csvExport.mjs'
import SearchInput from '@/common/components/SearchInput'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import Table from '@/common/components/table/AppTable'
import { Markdown } from '@/common/components/markdown'
import {
  RpcMethod,
  RpcTransport,
} from '@/common/consts/rpcMethods.generated.mjs'
import apiSource from '../../../../server/docs/api.md?raw'
import integrationGuideSource from '../../../../docs/engineering/跨层公共契约与生成规范.md?raw'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import { WorkbenchSection, useWorkbenchDrawerFocus } from '../components/WorkbenchPattern.jsx'
import DevIntegrationGuide from '../components/DevIntegrationGuide.jsx'

import DevProjectGraphView from '../components/DevProjectGraphView.jsx'
import DevTimestamp from '../components/DevTimestamp.jsx'
import DevIntegrationCallDetails from '../components/DevIntegrationCallDetails.jsx'
import { DevReadingReturn, returnToDevReadingSource } from '../components/DevReadingNavigation.jsx'
import { isDocumentReadingClick } from '../components/useDevDocumentReading.js'
import DevRPCContractReview from '../components/DevRPCContractReview.jsx'
import DevIntegrationRelationshipExamples, {
  DevIntegrationAccess,
} from '../components/DevIntegrationRelationships.jsx'
import { buildProjectGraph } from '../config/devProjectGraph.mjs'
import { buildIntegrationDomainSelectOptions } from '../config/devCatalogSelectOptions.mjs'
import { parseIntegrationSearch } from '../config/devIntegrationQuery.mjs'
import { readPermissionRelationshipSnapshot } from '../config/devPermissionRelationshipApi.mjs'
import { createDevQualityGateClient } from '../config/devQualityGates.mjs'
import { qualityGateViewStatus } from '../config/qualityGatePresentation.mjs'
import { resolveDevDocsReaderHref } from './devDocsNavigation.mjs'
import { DEV_PAGINATION } from '../config/devPagination.mjs'
import { DEV_DOCS_ROUTE, DEV_INTEGRATION_TITLE } from '../config/devRoutes.mjs'
import {
  INTEGRATION_PAGE_SIZE,
  INTEGRATION_GUIDE_DOCUMENT,
  buildIntegrationEntries,
  filterIntegrationEntries,
  integrationEndpoint,
  integrationPermissions,
  readIntegrationEvidence,
  readIntegrationGuide,
  readIntegrationBoundary,
  readIntegrationRelationshipExamples,
} from '../config/devIntegration.mjs'
import '../styles/dev-integration.css'
import { RpcInspection } from '../config/rpcInspection.generated.mjs'
import FilterSelect from '@/common/components/select/FilterSelect'

const DevIntegrationArchitecture = lazy(() => import('../components/DevIntegrationArchitecture.jsx'))
const graph = buildProjectGraph('integration')
const entries = buildIntegrationEntries(RpcMethod, apiSource, RpcInspection)
const availableMethods = new Set(entries.map(({ key }) => key))
const integrationGuide = readIntegrationGuide(integrationGuideSource)
const resolveGuideHref = (href) => resolveDevDocsReaderHref(href, INTEGRATION_GUIDE_DOCUMENT)
const integrationBoundary = readIntegrationBoundary(apiSource)
const relationshipExamples = readIntegrationRelationshipExamples(integrationGuideSource)

const emptyPermissions = new Map()
const accessPanelId = 'integration-access-panel'
const accessViews = [
  ['guide', '接入指引'],
  ['evidence', '接入验证'],
].map(([value, label]) => ({ value, label, tabId: `integration-tab-${value}`, panelId: accessPanelId }))
const domainOptions = buildIntegrationDomainSelectOptions(entries)
const contractLabel = (contract) =>
  contract?.kind === 'detail' ? '明细合同' :
    contract?.documentation ? '生成合同' : '章节说明'
const detailViews = [
  ['request', '请求参数'],
  ['response', '返回结果'],
  ['governance', '权限与证据'],
]

export default function DevIntegrationPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const inventorySurface = useRef(null)
  const reportButton = useRef(null)
  const directoryScroll = useRef(null)
  const reportContractFocus = useWorkbenchDrawerFocus()
  const drawerPanel = useRef(null)
  const detailMethod = useRef('')
  const sequenceButton = useRef(null)
  const restoreSequenceButton = useRef(false)
  const exampleMemory = useRef(null)
  const architecturePresentations = useRef(new Map())
  const query = parseIntegrationSearch(params)
  const readingChanges = query.view === 'changes'
  const readingCatalog = query.view === 'inventory' || readingChanges
  const readingEvidence = query.view === 'evidence'
  const previousReading = location.state?.flowReturnFrames?.at(-1)
  const architectureSource = query.view === 'architecture' && previousReading?.sharedHeader &&
    previousReading.pathname === location.pathname ? new URLSearchParams(previousReading.search) : null
  const systemReadingReturn = architectureSource?.get('view') === 'architecture' && architectureSource.get('architectureTab') === 'system'
    ? {
      params: architectureSource,
      layerJump: Boolean(previousReading.sourceContext?.systemEntry),
      restore: () => returnToDevReadingSource(navigate, location.state),
    }
    : null
  const accessView = accessViews.find(({ value }) => value === query.view)
  const guideSurface = useRef(null)
  const guideMaterials = params.get('guideMaterials')
  const guideMaterialsOpen = guideMaterials === '1' || (guideMaterials !== '0' && Boolean(query.node || query.example))
  const pendingParams = useRef(params)
  const [permissionState, setPermissionState] = useState({
    loading: true,
    data: null,
    error: false,
  })
  const [permissionReload, setPermissionReload] = useState(0)
  const [gateState, setGateState] = useState({
    loading: false,
    data: null,
    error: false,
  })
  const [gateReload, setGateReload] = useState(0)
  const [evidenceState, setEvidenceState] = useState({
    loading: false,
    data: null,
    error: false,
  })
  const [evidenceReload, setEvidenceReload] = useState(0)
  const gateClient = useMemo(() => createDevQualityGateClient(), [])

  useEffect(() => {
    pendingParams.current = params
  }, [params])

  useEffect(() => {
    if (!readingCatalog) return undefined
    const controller = new AbortController()
    setPermissionState({ loading: true, data: null, error: false })
    readPermissionRelationshipSnapshot({ signal: controller.signal })
      .then((snapshot) => {
        if (!controller.signal.aborted) {
          setPermissionState({
            loading: false,
            error: false,
            data: {
              associations: integrationPermissions(snapshot.permissions),
              readAt: snapshot.read_at,
            },
          })
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPermissionState({ loading: false, data: null, error: true })
        }
      })
    return () => controller.abort()
  }, [permissionReload, readingCatalog])

  useEffect(() => {
    if (readingEvidence) {
      setGateReload((value) => value + 1)
      setEvidenceReload((value) => value + 1)
    }
  }, [readingEvidence])

  useEffect(() => {
    if (!gateReload) return undefined
    const controller = new AbortController()
    setGateState({ loading: true, data: null, error: false })
    gateClient
      .summary({ signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          setGateState({ loading: false, data, error: false })
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setGateState({ loading: false, data: null, error: true })
        }
      })
    return () => controller.abort()
  }, [gateClient, gateReload])

  useEffect(() => {
    if (!evidenceReload) return undefined
    const controller = new AbortController()
    setEvidenceState({ loading: true, data: null, error: false })
    readIntegrationEvidence({ signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          setEvidenceState({ loading: false, data, error: false })
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setEvidenceState({ loading: false, data: null, error: true })
        }
      })
    return () => controller.abort()
  }, [evidenceReload])

  useEffect(() => {
    const container = guideSurface.current
    if (!container) return undefined
    const followGuideLink = (event) => {
      if (!isDocumentReadingClick(event)) return
      const anchor = event.target?.closest?.('a[href]')
      if (!anchor || !container.contains(anchor) || (anchor.target && anchor.target !== '_self')) return
      const href = anchor.getAttribute('href')
      if (!href.startsWith(`${DEV_DOCS_ROUTE}?path=`)) return
      event.preventDefault()
      navigate(href)
    }
    container.addEventListener('click', followGuideLink)
    return () => container.removeEventListener('click', followGuideLink)
  }, [navigate, query.view, guideMaterialsOpen])

  const updateQuery = useCallback(
    (values, replace = false) => {
      // Router search updates do not queue; merge rapid filter changes before
      // the preceding navigation has rendered. The URL remains the saved state.
      const next = new URLSearchParams(pendingParams.current)
      for (const [key, value] of Object.entries(values)) {
        next.delete(key)
        if (value) next.set(key, String(value))
      }
      pendingParams.current = next
      setParams(next, { replace, state: location.state })
    },
    [setParams, location.state]
  )
  const selectNode = useCallback((node) => updateQuery({ node }), [updateQuery])
  const openMethod = (rpc) => updateQuery({ rpc, section: '' })
  const openReportMethod = (rpc, trigger) => {
    const target = trigger || document.querySelector(
      `.erp-dev-rpc-review [data-row-key="${CSS.escape(rpc)}"] button[aria-haspopup="dialog"]`
    )
    if (target) reportContractFocus.remember(target)
    updateQuery({ rpc, change: '', detail: '', section: '' })
  }
  const openChanges = () => {
    directoryScroll.current = window.scrollY
    updateQuery({ view: 'changes', rpc: '', detail: '', section: '' })
  }
  const returnToCatalog = () => {
    directoryScroll.current ??= 0
    updateQuery({ view: 'inventory', rpc: '', detail: '', section: '', change: '' })
  }
  useLayoutEffect(() => {
    if (directoryScroll.current === null) return
    if (readingChanges) {
      window.scrollTo({ top: 0, behavior: 'instant' })
    } else if (query.view === 'inventory') {
      window.scrollTo({ top: directoryScroll.current, behavior: 'instant' })
      directoryScroll.current = null
      reportButton.current?.focus({ preventScroll: true })
    }
  }, [query.view, readingChanges])
  const closeDetails = () => {
    if (readingChanges) reportContractFocus.close()
    updateQuery({ rpc: '', detail: '', section: '' })
  }
  const revealRequestedContractSection = useCallback(({ resetPanel = false } = {}) => {
    const panel = drawerPanel.current?.querySelector('.erp-dev-integration__detail-panel')
    const section = query.detail === 'governance' && query.section
      ? panel?.querySelector(`[data-integration-section="${query.section}"]`)
      : null
    if (section) {
      section.scrollIntoView({ block: 'nearest' })
      section.focus({ preventScroll: true })
    } else if (resetPanel) {
      panel?.scrollTo(0, 0)
    }
  }, [query.detail, query.section])
  const afterContractTransition = (open) => {
    if (readingChanges) reportContractFocus.afterOpenChange(open)
    if (open) {
      if (restoreSequenceButton.current) {
        restoreSequenceButton.current = false
        sequenceButton.current?.focus({ preventScroll: true })
      } else {
        revealRequestedContractSection()
      }
      return
    }
    if (readingChanges) return
    requestAnimationFrame(() => {
      if (pendingParams.current.has('rpc')) return
      const method = detailMethod.current
      detailMethod.current = ''
      const rowButton = method && inventorySurface.current?.querySelector(
        `[data-row-key="${CSS.escape(method)}"] button[aria-haspopup="dialog"]`
      )
      const target = rowButton || document.getElementById('integration-search')
      target?.focus({ preventScroll: true })
    })
  }
  const updateFilters = (values, replace = false) =>
    updateQuery({ ...values, page: query.rpc ? 1 : '' }, replace)
  const clearFilters = () => updateFilters({ domain: '', q: '' })
  const permissionMap = permissionState.data?.associations || emptyPermissions
  const filtered = useMemo(() => filterIntegrationEntries(entries, { domain: query.domain, q: query.q }), [query.domain, query.q])
  const selected = readingCatalog
    ? entries.find((entry) => entry.key === query.rpc)
    : undefined
  const readingMethodFromDiagram = Boolean(selected && location.state?.flowReturnFrames?.at(-1)?.sourceContext?.integrationDiagram)
  const selectedPosition = selected && !readingChanges ? filtered.findIndex((entry) => entry.key === selected.key) : -1
  const page = Math.min(
    selectedPosition >= 0 && !params.has('page')
      ? Math.floor(selectedPosition / INTEGRATION_PAGE_SIZE) + 1 : query.page,
    Math.max(1, Math.ceil(filtered.length / INTEGRATION_PAGE_SIZE))
  )
  useEffect(() => {
    if (selectedPosition >= 0 && query.page !== page) {
      updateQuery({ page: page === 1 ? '' : page }, true)
    }
  }, [page, query.page, selectedPosition, updateQuery])
  const selectedPermissions = selected
    ? permissionMap.get(selected.key) || []
    : []
  useLayoutEffect(() => {
    if (selected) detailMethod.current = selected.key
    revealRequestedContractSection({ resetPanel: true })
  }, [revealRequestedContractSection, selected])
  const gateStatus = gateState.data
    ? qualityGateViewStatus(gateState.data, 'server', '')
    : null
  const scenarioStatus = (status) =>
    ({
      passed: evidenceState.data?.current ? '通过' : '历史通过',
      failed: '失败',
      skipped: '跳过',
      missing: '未执行或缺少完整结果',
    })[status]
  const associatedScenarios =
    evidenceState.data?.scenarios.filter((row) =>
      row.methods.includes(selected?.key)
    ) || []
  const evidenceActionLabel = evidenceState.error
    ? '重试关联场景证据'
    : evidenceState.data ? '刷新关联场景证据' : '读取关联场景证据'
  const permissionText = (entry) => {
    if (permissionState.loading) return '正在读取'
    if (permissionState.error) return '读取失败'
    const values = permissionMap.get(entry.key) || []
    return values.length
      ? values
          .slice(0, 2)
          .map((item) => item.name)
          .join('、') + (values.length > 2 ? ` 等 ${values.length} 项` : '')
      : '未登记'
  }
  const columns = [
    {
      title: '业务接口 / 方法',
key: 'method',
width: '27%',
      render: (_, entry) => (
        <span className="erp-dev-integration__identity">
          <strong>{entry.label || entry.method}</strong>
          <code>{entry.key}</code>
        </span>
      ),
    },
    { title: '领域', dataIndex: 'domainLabel', width: '9%' },
    { title: '类别', key: 'kind', width: '10%', render: (_, entry) => <Tag>{entry.contract ? contractLabel(entry.contract) : '未登记合同'}</Tag> },
    { title: '权限与状态', key: 'permissions', width: '18%', render: (_, entry) => permissionText(entry) },
    { title: '调用用途', dataIndex: 'description', width: '26%', render: (description) => description || '用途未登记' },
    {
      title: '合同',
key: 'contract',
width: '10%',
      render: (_, entry) => (
        <Button type="link" aria-label={`查看合同 · ${entry.label || entry.method} ${entry.key}`} aria-haspopup="dialog" onClick={() => openMethod(entry.key)}>
          查看合同
        </Button>
      ),
    },
  ]
  const exportInventory = () => downloadCSVRows({
    filename: '接口目录.csv',
    rows: [
      ['业务接口', '方法', '领域', '类别', '调用用途'],
      ...filtered.map((entry) => [entry.label || entry.method, entry.key, entry.domainLabel,
        entry.contract ? contractLabel(entry.contract) : '未登记合同', entry.description || '用途未登记']),
    ],
  })

  return (
    <div className="erp-dev-workspace-page erp-dev-tool-page erp-dev-integration">
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-integration__header"
        title={<Typography.Title level={1}>{DEV_INTEGRATION_TITLE}</Typography.Title>}
        showSharedReadingReturn={!readingMethodFromDiagram}
        hideSharedReadingReturnButton={Boolean(systemReadingReturn)}
        tools={query.view === 'inventory' ? <Button size="small" icon={<DownloadOutlined aria-hidden="true" />} onClick={exportInventory} disabled={filtered.length === 0}>导出目录</Button> : undefined}
      >
        <DevReadingReturn />
      </DevPageHeader>

      <main className="erp-dev-integration__main">
        {accessView ? (
          <SlidingTabList
            className="erp-dev-integration__tabs"
            aria-label="接入核对内容"
            options={accessViews}
            value={accessView.value}
            onChange={(view) => updateQuery({ view, access: '' })}
          />
        ) : null}
        <div
          className="erp-dev-integration__panel"
          role={accessView ? 'tabpanel' : undefined}
          id={accessView?.panelId}
          aria-labelledby={accessView?.tabId}
        >
          {readingCatalog ? (
            <>
              {readingChanges ? (
                <DevRPCContractReview
                  availableMethods={availableMethods}
                  onOpenMethod={openReportMethod}
                  onBack={returnToCatalog}
                />
              ) : (
                <>
                  <div className="erp-dev-integration__filters">
                    <div className="erp-dev-integration__filter-controls">
                      <div className="erp-dev-integration__filter erp-dev-integration__filter--search">
                        <label htmlFor="integration-search">搜索</label>
                        <SearchInput
                          id="integration-search"
                          aria-label="搜索接口名称、方法名或用途"
                          placeholder="搜接口或方法"
                          allowClear
                          value={query.q}
                          onSearch={(q) => updateFilters({ q }, true)}
                        />
                      </div>
                      <div className="erp-dev-integration__filter">
                        <label htmlFor="integration-domain">领域</label>
                        <FilterSelect
                          id="integration-domain"
                          label=""
                          aria-label="筛选业务域"
                          allowClear
                          virtual={false}
                          listHeight={420}
                          value={query.domain || undefined}
                          placeholder="全部领域"
                          options={domainOptions}
                          onChange={(domain) => updateFilters({ domain })}
                        />
                      </div>
                      {query.domain || query.q ? <Button type="text" aria-label="重置筛选" onClick={clearFilters}>重置</Button> : null}
                    </div>
                  </div>
                  <div className="erp-dev-integration__inventory-surface" ref={inventorySurface}>
                    <WorkbenchSection
                      className="erp-dev-integration__surface erp-dev-integration__surface--catalog"
                      aria-label="接口清单"
                      title={<span aria-live="polite">接口清单 · {filtered.length} 项</span>}
                      actions={<Button ref={reportButton} type="primary" onClick={openChanges}>查看本轮变更</Button>}
                    >
                      <Table
                        rowKey="key"
                        rowClassName={(entry) => entry.key === selected?.key ? 'erp-dev-integration__row--selected' : ''}
                        onRow={(entry) => ({ 'aria-selected': entry.key === selected?.key })}
                        size="small"
                        columns={columns}
                        dataSource={filtered}
                        scroll={{ x: 780 }}
                        pagination={{
                      ...DEV_PAGINATION,
                      current: page,
                      pageSize: INTEGRATION_PAGE_SIZE,
                      showSizeChanger: false,
                      hideOnSinglePage: true,
                      onChange: (nextPage) => updateQuery({ page: nextPage === 1 && !query.rpc ? '' : nextPage }),
                    }}
                        locale={{ emptyText: <Empty description="没有匹配的接口，请调整或清除筛选" /> }}
                      />
                      <div className="erp-dev-integration__source erp-dev-integration__permission-source" aria-label="权限来源">
                        {permissionState.loading ? <span>正在读取登记开发库的权限关联。</span> : null}
                        {permissionState.error ? <span role="alert">权限关联读取失败，当前不能判断是否已登记。</span> : null}
                        {permissionState.data ? <DevTimestamp value={permissionState.data.readAt} action="权限登记读取于" /> : null}
                        <Button size="small" loading={permissionState.loading} onClick={() => setPermissionReload((value) => value + 1)}>
                          {permissionState.error ? '重试权限读取' : '刷新权限关联'}
                        </Button>
                      </div>
                    </WorkbenchSection>
                  </div>
                </>
              )}
              <AppDrawer
                className="erp-dev-integration__drawer"
                panelRef={drawerPanel}
                title={<h2>{selected?.label || selected?.method || '接口调用合同'}</h2>}
                closable={{ placement: 'end', 'aria-label': '关闭接口合同' }}
                width="min(490px, 100vw)"
                open={Boolean(selected)}
                onClose={closeDetails}
                afterOpenChange={afterContractTransition}
                destroyOnHidden
              >
                {selected ? (
                  <section className="erp-dev-integration__reader" aria-label="当前接口详情">
                    {readingMethodFromDiagram ? <DevReadingReturn sharedHeader /> : null}
                    <div className="erp-dev-integration__detail-identity">
                      <span>{selected.domainLabel}</span>
                      <code>{selected.domain} / {selected.method}</code>
                      <p>{selected.description || '当前方法用途尚未登记。'}</p>
                    </div>
                    <div className="erp-dev-integration__detail">
                      <div className="erp-dev-integration__endpoint">
                        <strong>{RpcTransport.method}</strong>
                        <code>{integrationEndpoint(selected.domain, RpcTransport)}</code>
                        <span className="erp-dev-integration__note">JSON-RPC</span>
                        <Tag>{selected.contract ? contractLabel(selected.contract) : '未登记合同'}</Tag>
                      </div>
                      <div className="erp-dev-integration__access-summary">
                        <span>按正式合同鉴权 · 未关联实际适配器</span>
                      </div>
                      {!readingChanges && selectedPosition < 0 ? (
                        <div className="erp-dev-integration__access-summary" role="status">
                          <span>当前接口不在筛选结果中。</span>
                          <Button type="link" onClick={() => updateQuery({ domain: selected.domain, q: '', page: '' })}>在清单中定位接口</Button>
                        </div>
                      ) : null}
                      <SlidingTabList
                        className="erp-navigation-tabs erp-navigation-tabs--options erp-dev-integration__detail-tabs"
                        aria-label="接口详情资料"
                      >
                        {detailViews.map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            role="tab"
                            id={`integration-detail-tab-${key}`}
                            aria-controls={`integration-detail-panel-${key}`}
                            aria-selected={query.detail === key}
                            onClick={() => {
                    if (query.detail !== key) updateQuery({ detail: key, section: '' })
                  }}
                          >
                            {label}
                          </button>
              ))}
                      </SlidingTabList>
                      <div
                        className="erp-dev-integration__detail-panel"
                        role="tabpanel"
                        id={`integration-detail-panel-${query.detail}`}
                        aria-labelledby={`integration-detail-tab-${query.detail}`}
                      >
                        {query.detail === 'governance' ? (
                          <div className="erp-dev-integration__governance-detail">
                            <section data-integration-section="access" tabIndex={-1} className={query.section === 'access' ? 'erp-dev-integration__section--target' : ''}>
                              <DevIntegrationAccess
                                boundary={integrationBoundary}
                                method
                                guide={integrationGuide}
                              />
                            </section>
                            <section data-integration-section="permissions" tabIndex={-1} className={query.section === 'permissions' ? 'erp-dev-integration__section--target' : ''}>
                              <div className="erp-dev-integration__section-heading">
                                <h2>权限登记</h2>
                                <Tag>{permissionState.loading ? '正在读取' : permissionState.error ? '读取失败' : selectedPermissions.length ? '已关联登记' : '未登记'}</Tag>
                              </div>
                              <p>{permissionText(selected)}</p>
                              {permissionState.error ? <Button size="small" onClick={() => setPermissionReload((value) => value + 1)}>重试权限读取</Button> : null}
                              <div className="erp-dev-integration__permission-codes">
                                {selectedPermissions.map((permission) => <code key={permission.key}>{permission.key}</code>)}
                              </div>
                              {selected.contract?.kind === 'detail' ? (
                                <div className="erp-dev-integration__method-authorization">
                                  <Markdown source={selected.contract.authorization} />
                                </div>
                    ) : null}
                              {selectedPermissions.some((permission) => permission.conditions.length) ? (
                                <section className="erp-dev-reading-section erp-dev-integration__permission-conditions">
                                  <h3>权限登记的补充条件</h3>
                                  {selectedPermissions.filter((permission) => permission.conditions.length).map((permission) => (
                                    <div key={permission.key}>
                                      <strong>{permission.name}</strong>
                                      {[...new Set(permission.conditions)].map((condition) => <p key={condition}>{condition}</p>)}
                                    </div>
                        ))}
                                </section>
                    ) : null}
                            </section>
                            <section data-integration-section="contract" tabIndex={-1} className={query.section === 'contract' ? 'erp-dev-integration__section--target' : ''}>
                              <div className="erp-dev-integration__section-heading">
                                <h2>正式合同</h2>
                                <Tag>{selected.contract ? contractLabel(selected.contract) : '未逐项登记'}</Tag>
                              </div>
                              {selected.contract ? (
                                <p>
                                  {contractLabel(selected.contract)}：
                                  {selected.contract.documentation?.heading.title || selected.contract.heading.title}
                                </p>
                    ) : (
                      <p>未逐项登记，需核对所属处理逻辑与领域合同。</p>
                    )}
                              {selected.contract?.kind === 'detail' ? (
                                <>
                                  {!selected.contract.documentation ? (
                                    <>
                                      <h3>入参与边界</h3>
                                      <Markdown source={selected.contract.fields} />
                                    </>
                        ) : null}
                                  <h3>并发与重试</h3>
                                  <Markdown source={selected.contract.retry} />
                                </>
                    ) : selected.contract ? (
                      <p>当前仅关联方法所在章节，不能据此认定字段合同完整。</p>
                    ) : null}
                            </section>
                            <section data-integration-section="evidence" tabIndex={-1} className={query.section === 'evidence' ? 'erp-dev-integration__section--target' : ''}>
                              <div className="erp-dev-integration__section-heading">
                                <h2>验证依据</h2>
                                <Tag>需核对运行证据</Tag>
                              </div>
                              {evidenceState.error ? <p role="alert">场景运行证据读取失败，请重试或到质量门禁核对。</p> : null}
                              {evidenceState.loading ? <p role="status">正在读取关联场景证据。</p> : null}

                              {associatedScenarios.length ? (
                                <ul>
                                  {associatedScenarios.map((row) => (
                                    <li key={row.test}>
                                      {row.label}：{scenarioStatus(row.status)}
                                    </li>
                        ))}
                                </ul>
                    ) : (
                      <p>
                        {evidenceState.data
                          ? '未关联场景运行结果，当前接口验证结果为未验证。'
                          : '尚未读取场景运行证据，当前接口验证结果为未验证。'}
                      </p>
                    )}
                              <p>关联场景不等于该接口全部参数和授权条件已验证。</p>
                              {evidenceState.data?.run ? (
                                <p className="erp-dev-integration__note">
                                  {evidenceState.data.current ? '源码身份与当前工作区一致' : '历史证据，未覆盖当前工作区'}
                                  {evidenceState.data.run.finishedAt ? <DevTimestamp value={evidenceState.data.run.finishedAt} action=" · 运行完成于" /> : null}
                                </p>
                              ) : null}
                              <Button size="small" aria-label={evidenceActionLabel} loading={evidenceState.loading} onClick={() => setEvidenceReload((value) => value + 1)}>
                                {evidenceActionLabel}
                              </Button>
                            </section>
                          </div>
              ) : (
                <DevIntegrationCallDetails
                  entry={selected}
                  view={query.detail}
                  format={query.format}
                  onFormatChange={(format) => updateQuery({ format: format === 'json' ? '' : format })}
                  onContract={() => updateQuery({ detail: 'governance', section: 'contract' })}
                  onSequence={() => updateQuery({ view: 'architecture', architecture: 'sequence', architectureTab: '', chain: '', fromMethod: readingChanges ? 'changes' : '1' })}
                  sequenceRef={sequenceButton}
                  exampleMemory={exampleMemory}
                />
              )}
                      </div>
                    </div>
                  </section>
                ) : null}
              </AppDrawer>
              {query.rpc && !selected ? (
                <p role="status">
                  该接口未在当前生成物中登记。
                  <Button type="link" onClick={closeDetails}>
                    清除选择
                  </Button>
                </p>
              ) : null}
            </>
          ) : query.view === 'architecture' ? (
            <Suspense fallback={<p role="status">正在读取架构与数据…</p>}>
              <DevIntegrationArchitecture
                params={params}
                presentations={architecturePresentations.current}
                onPatch={updateQuery}
                systemReadingReturn={systemReadingReturn}
                onReturnToMethod={['1', 'changes'].includes(params.get('fromMethod')) && query.rpc ? () => {
                  restoreSequenceButton.current = true
                  updateQuery({ view: params.get('fromMethod') === 'changes' ? 'changes' : 'inventory', architecture: '', fromMethod: '' })
                } : undefined}
              />
            </Suspense>
          ) : readingEvidence ? (
            <WorkbenchSection className="erp-dev-integration__surface erp-dev-integration__evidence" title="既有门禁与场景运行证据">
              <div className="erp-dev-integration__evidence-content">
                <p className="erp-dev-integration__note">
                  权限登记供核对，回归来源与整体门禁不能证明逐接口验证通过。
                </p>
                <section
                  className="erp-dev-integration__source"
                  aria-label="门禁整体证据"
                >
                  <strong>门禁整体证据</strong>
                  {!gateState.data && !gateState.error ? (
                    <span role="status">正在读取门禁证据。</span>
                  ) : null}
                  {gateState.error ? (
                    <span role="alert">门禁证据读取失败，结果未验证。</span>
                  ) : null}
                  {gateStatus ? (
                    <span>
                      {gateStatus.title} ·{' '}
                      {gateState.data.serverEvidence.gitSha
                        ? `证据提交 ${gateState.data.serverEvidence.gitSha.slice(0, 12)}`
                        : '缺少证据提交'}
                      {!gateState.data.serverEvidence.current
                        ? ' · 未匹配当前提交'
                        : ''}
                      {!gateState.data.serverEvidence.coversWorkingTree
                        ? ' · 未覆盖当前工作区'
                        : ''}
                      {gateState.data.repository.dirty ? ' · 工作区有未提交改动' : ''}
                    </span>
                  ) : null}
                  {gateState.data ? (
                    <DevTimestamp value={gateState.data.generatedAt} action="读取于" />
                  ) : null}
                  <Button
                    size="small"
                    aria-label="刷新门禁证据"
                    loading={gateState.loading}
                    onClick={() => setGateReload((value) => value + 1)}
                  >
                    刷新门禁证据
                  </Button>
                </section>
                <section
                  className="erp-dev-integration__table"
                  aria-label="模拟接入运行证据"
                >
                  <div className="erp-dev-integration__source">
                    <h3>模拟接入运行证据</h3>
                    <Button
                      size="small"
                      loading={evidenceState.loading}
                      onClick={() => setEvidenceReload((value) => value + 1)}
                    >
                      刷新场景证据
                    </Button>
                  </div>
                  {evidenceState.error ? (
                    <p role="alert">场景运行证据读取失败，请核对原始报告后重试。</p>
                  ) : null}
                  {!evidenceState.data && !evidenceState.error ? (
                    <p role="status">正在读取场景运行证据。</p>
                  ) : null}
                  {evidenceState.data ? (
                    <>
                      <p>
                        {evidenceState.data.run ? (
                          <>
                            {evidenceState.data.current
                              ? '源码身份与当前工作区一致'
                              : '历史证据，未覆盖当前工作区'}
                            {evidenceState.data.run.repository
                              ? ` · 提交 ${evidenceState.data.run.repository.commit.slice(0, 12)} · 指纹 ${evidenceState.data.run.repository.fingerprint.slice(0, 12)}`
                              : ' · 缺少源码身份'}
                            {` · ${evidenceState.data.run.scopeLabel || '数据库验证'}${evidenceState.data.run.status === 'passed' ? '通过' : '未通过'} · 清理${evidenceState.data.run.cleanupComplete ? '完成' : '未证明完成'}`}
                          </>
                        ) : (
                          '尚无可关联的隔离数据库运行回执。'
                        )}
                      </p>
                      {evidenceState.data.run?.finishedAt ? (
                        <DevTimestamp
                          value={evidenceState.data.run.finishedAt}
                          action="运行完成于"
                        />
                      ) : null}
                      <Table
                        rowKey="test"
                        size="small"
                        pagination={false}
                        dataSource={evidenceState.data.scenarios}
                        columns={[
                          { title: '模拟场景', dataIndex: 'label' },
                          {
                            title: '执行结果',
                            dataIndex: 'status',
                            render: scenarioStatus,
                          },
                          {
                            title: '回归用例',
                            dataIndex: 'test',
                            render: (test) => <code>{test}</code>,
                          },
                        ]}
                      />
                      {evidenceState.data.run ? (
                        <p>
                          原始回执：<code>{evidenceState.data.run.receipt}</code>
                        </p>
                      ) : null}
                      <p className="erp-dev-integration__note">
                        结果只证明对应模拟场景；不代表全部接口、外部合作方授权或真实第三方验收通过。
                      </p>
                    </>
                  ) : null}
                </section>
              </div>
            </WorkbenchSection>
          ) : (
            <>
              <DevIntegrationGuide
                stepKey={params.get('guideStep')}
                onStepChange={(guideStep) => updateQuery({ guideStep })}
                onReview={() => updateQuery({ view: 'evidence', access: '', guideStep: '' })}
              />
              <details
                className="erp-dev-integration__materials"
                open={guideMaterialsOpen}
                onToggle={(event) => {
                  const { open } = event.currentTarget
                  if (open !== guideMaterialsOpen) updateQuery({ guideMaterials: open ? '1' : '0' }, true)
                }}
              >
                <summary>接入方式、关系示例与边界资料</summary>
                {guideMaterialsOpen ? (
                  <div className="erp-dev-integration__materials-content">
                    <section className="erp-dev-integration__table erp-dev-integration__guide" aria-label="接入方式选择" ref={guideSurface}>
                      <h2>接入方式选择</h2>
                      {integrationGuide ? (
                        <>
                          <Markdown source={integrationGuide.selectionSource} resolveLinkHref={resolveGuideHref} />
                          {integrationGuide.boundarySource ? <div className="erp-dev-integration__note"><Markdown source={integrationGuide.boundarySource} resolveLinkHref={resolveGuideHref} /></div> : null}
                          <section className="erp-dev-reading-section erp-dev-integration__guide-notes">
                            <h3>登记与验收说明</h3>
                            <Markdown source={integrationGuide.detailsSource} resolveLinkHref={resolveGuideHref} />
                          </section>
                        </>
                      ) : <p role="status">接入方式选择指引缺失，请核对正式规范。</p>}
                    </section>
                    <section className="erp-dev-integration__table erp-dev-integration__relationships">
                      <DevIntegrationAccess boundary={integrationBoundary} />
                    </section>
                    <DevIntegrationRelationshipExamples examples={relationshipExamples} value={query.example} onChange={(example) => updateQuery({ example })} />
                    <section className="erp-dev-reading-section erp-dev-integration__graph">
                      <h3>接入边界图</h3>
                      <div className="erp-dev-project-relationships">
                        <DevProjectGraphView graph={graph} selectedNodeId={query.node} onNodeSelect={selectNode} />
                      </div>
                    </section>
                  </div>
                ) : null}
              </details>
            </>
          )}
        </div>
      </main>

    </div>
  )
}
