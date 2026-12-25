import React, { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ApiOutlined, DownloadOutlined, NodeIndexOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import { Button, Space, Tag, Typography } from 'antd'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import ClipboardCopyButton from '@/common/components/feedback/ClipboardCopyButton.jsx'
import SupplementalHelp from '@/common/components/help/SupplementalHelp.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import SidePanelLayout from '@/common/components/layout/SidePanelLayout.jsx'
import { downloadCSVRows } from '@/erp/utils/csvExport.mjs'
import SearchInput from '@/common/components/SearchInput'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import Table from '@/common/components/table/AppTable'
import WorkbenchMarkdown from '../components/WorkbenchMarkdown.jsx'
import {
  RpcMethod,
  RpcTransport,
} from '@/common/consts/rpcMethods.generated.mjs'
import apiSource from '../../../../server/docs/api.md?raw'
import integrationGuideSource from '../../../../docs/engineering/跨层公共契约与生成规范.md?raw'
import { BusinessDataTable, BusinessOperationPanel } from '@/erp/components/business-list/BusinessListLayout.jsx'
import { recordDetailRow } from '@/erp/components/business-list/RecordDetailLayout.jsx'
import DevPageHeader, { DevPageRefresh } from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import { WorkbenchEmpty, WorkbenchSection, WorkbenchSectionHeading, WorkbenchSurface, useWorkbenchPanelFocus, useWorkbenchListGroups } from '../components/WorkbenchPattern.jsx'
import DevIntegrationGuide from '../components/DevIntegrationGuide.jsx'

import DevProjectGraphView from '../components/DevProjectGraphView.jsx'
import DevTimestamp from '../components/DevTimestamp.jsx'
import DevIntegrationCallDetails from '../components/DevIntegrationCallDetails.jsx'
import { readingSourceFor, DevDocumentReferenceLink, DevReadingLink, DevReadingReturn, returnToDevReadingSource } from '../components/DevReadingNavigation.jsx'
import { isDocumentReadingClick } from '../components/useDevDocumentReading.js'
import DevRPCContractReview from '../components/DevRPCContractReview.jsx'
import { DevIntegrationAccess } from '../components/DevIntegrationRelationships.jsx'
import { IntegrationRelations, ScenarioOperations } from '../components/DevIntegrationOperationLinks.jsx'
import { operationByMethod, sequenceType } from '../config/devIntegrationOperations.mjs'
import { buildProjectGraph } from '../config/devProjectGraph.mjs'
import { resolveDevWorkspaceTool } from '../config/devWorkspaceTools.mjs'
import { buildIntegrationDomainSelectOptions } from '../config/devCatalogSelectOptions.mjs'
import { integrationDetailViews, parseIntegrationSearch, sequenceLabels } from '../config/devIntegrationQuery.mjs'
import { readPermissionRelationshipSnapshot } from '../config/devPermissionRelationshipApi.mjs'
import { resolveDevDocsReaderHref } from './devDocsNavigation.mjs'
import { createBusinessTablePagination, DEFAULT_BUSINESS_PAGE_SIZE, normalizeBusinessPageSize } from '@/common/utils/pagination.mjs'
import { DEV_DOCS_ROUTE, DEV_INTEGRATION_TITLE, DEV_INTEGRATION_ROUTE } from '../config/devRoutes.mjs'
import {
  INTEGRATION_GUIDE_DOCUMENT,
  buildIntegrationEntries,
  filterIntegrationEntries,
  integrationEndpoint,
  integrationPermissions,
  readIntegrationEvidence,
  readIntegrationGuide,
  readIntegrationBoundary,
  readIntegrationScenarios,
} from '../config/devIntegration.mjs'
import '../styles/dev-integration.css'
import { RpcInspection } from '../config/rpcInspection.generated.mjs'
import DevIntegrationDomainFilter from '../components/DevIntegrationDomainFilter.jsx'
import { useDevTestingMobileNavigation } from '../components/DevTestingMobileNavigation.jsx'

const DevIntegrationArchitecture = lazy(() => import('../components/DevIntegrationArchitecture.jsx'))
const DevIntegrationSequence = lazy(() => import('../components/DevIntegrationSequence.jsx'))
const graph = buildProjectGraph('integration')
const entries = buildIntegrationEntries(RpcMethod, apiSource, RpcInspection)
const availableMethods = new Set(entries.map(({ key }) => key))
const integrationGuide = readIntegrationGuide(integrationGuideSource)
const resolveGuideHref = (href) => resolveDevDocsReaderHref(href, INTEGRATION_GUIDE_DOCUMENT)
const integrationBoundary = readIntegrationBoundary(apiSource)
const scenarios = readIntegrationScenarios(apiSource)

const emptyPermissions = new Map()
const accessPanelId = 'integration-access-panel'
const accessViews = [
  ['guide', '接入指引'],
  ['evidence', '接入验证'],
].map(([value, label]) => ({ value, label, tabId: `integration-tab-${value}`, panelId: accessPanelId }))
const domainOptions = buildIntegrationDomainSelectOptions(entries)
const contractLabel = (contract) =>
  contract?.kind === 'detail' ? '明细合同' :
    contract?.documentation?.generated ? '生成合同' : contract?.documentation ? '字段合同' : '章节说明'

function ContractWorkspace({ readingChanges, children }) {
  // 目录和合同只分配正文宽度。变更报告仍沿用报告自身的详情与返回层级。
  if (readingChanges) return children
  return <SidePanelLayout storageKey="plush_dev_integration_catalog" documentFlow>{children}</SidePanelLayout>
}

function SequenceIcon({ entry }) {
  const type = sequenceType(entry)
  if (type === 'missing') return null
  const Icon = type === 'business' ? NodeIndexOutlined : ApiOutlined
  return <Icon className="erp-dev-integration__sequence-icon" data-timing={type} aria-label={sequenceLabels[type]} title={sequenceLabels[type]} />
}

function SequenceFilterLabel() {
  return (
    <Space size={0} align="center">
      时序
      <SupplementalHelp
        label="时序筛选"
        content={(
          <Space direction="vertical" size={6}>
            <div><strong>{sequenceLabels.business}</strong> 人工维护业务步骤，自动绘制关键条件、事务和异常分支。</div>
            <div><strong>{sequenceLabels.call}</strong> 从后端代码自动提取调用关系，实际路径随请求而定。</div>
            <div><strong>{sequenceLabels.missing}</strong> 缺少可靠的绘图依据。</div>
            <div>同一接口只计一次，优先展示业务时序。</div>
          </Space>
        )}
      />
    </Space>
  )
}

export default function DevIntegrationPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const inventorySurface = useRef(null)
  useWorkbenchListGroups(inventorySurface)
  const { menuTrigger, menuPanel } = useDevTestingMobileNavigation()
  const reportContractFocus = useWorkbenchPanelFocus()
  const drawerPanel = useRef(null)
  const detailMethod = useRef('')
  const rowPosition = useRef(null)
  const exampleMemory = useRef(null)
  const fieldPosition = useRef(null)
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
  const pendingParams = useRef(params)
  const [permissionState, setPermissionState] = useState({
    loading: true,
    data: null,
    error: false,
  })
  const [permissionReload, setPermissionReload] = useState(0)
  const [evidenceState, setEvidenceState] = useState({
    loading: false,
    data: null,
    error: false,
  })
  const [evidenceReload, setEvidenceReload] = useState(0)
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
    const container = guideSurface.current
    if (!container) return undefined
    const followGuideLink = (event) => {
      if (!isDocumentReadingClick(event)) return
      const anchor = event.target?.closest?.('a[href]')
      if (!anchor || !container.contains(anchor) || (anchor.target && anchor.target !== '_self')) return
      const href = anchor.getAttribute('href')
      if (!href.startsWith(`${DEV_DOCS_ROUTE}?path=`)) return
      event.preventDefault()
      navigate(href, { state: { readingSource: readingSourceFor(location) }, preventScrollReset: true })
    }
    container.addEventListener('click', followGuideLink)
    return () => container.removeEventListener('click', followGuideLink)
  }, [navigate, query.view, location])

  const updateQuery = useCallback(
    (values, replace = false, state = location.state) => {
      // Router search updates do not queue; merge rapid filter changes before
      // the preceding navigation has rendered. The URL remains the saved state.
      const next = new URLSearchParams(pendingParams.current)
      for (const [key, value] of Object.entries(values)) {
        next.delete(key)
        if (value) next.set(key, String(value))
      }
      pendingParams.current = next
      setParams(next, { replace, state, preventScrollReset: readingChanges })
    },
    [setParams, location.state, readingChanges]
  )
  const selectNode = useCallback((node) => updateQuery({ node }), [updateQuery])
  const openMethod = (rpc, row) => {
    if (rpc === query.rpc) return
    rowPosition.current = { rpc, top: row.getBoundingClientRect().top }
    updateQuery({ rpc, section: '' })
  }
  // 同一条变更只占一层历史。差异切换到正式合同、面板内切页都沿用这一层。
  const openReportPanel = (values) => {
    updateQuery(values, false, { ...location.state, reportPanel: values.change || values.rpc })
  }
  const closeReportPanel = () => {
    const method = query.rpc || params.get('change')
    if (method && location.state?.reportPanel === method) {
      navigate(-1)
      return
    }
    // 直达详情链接没有本页创建的上一层，原地收起并保留报告筛选。
    updateQuery({ change: '', rpc: '', detail: '', section: '' }, true)
  }
  const openReportMethod = (rpc) => {
    const target = document.getElementById(`rpc-change-${rpc}`)
    if (target) reportContractFocus.remember(target)
    updateQuery({ rpc, change: '', detail: '', section: '' }, true)
  }
  useLayoutEffect(() => {
    if (readingChanges) window.scrollTo({ top: 0, behavior: 'instant' })
  }, [readingChanges])
  const closeDetails = () => {
    if (location.state?.flowReturnFrames?.at(-1)?.sourceContext?.integrationDiagram) {
      returnToDevReadingSource(navigate, location.state)
      return
    }
    if (readingChanges) {
      reportContractFocus.close()
      closeReportPanel()
      return
    }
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
      const saved = fieldPosition.current
      const resume = !query.section && saved?.rpc === query.rpc && saved.detail === query.detail
      panel?.scrollTo(0, resume ? saved.top : 0)
      if (query.section !== 'example') fieldPosition.current = null
    }
  }, [query.detail, query.rpc, query.section])
  const afterContractTransition = (open) => {
    if (readingChanges) reportContractFocus.afterOpenChange(open)
    if (open) {
      revealRequestedContractSection()
      return
    }
    if (readingChanges) return
    requestAnimationFrame(() => {
      if (pendingParams.current.has('rpc')) return
      const method = detailMethod.current
      detailMethod.current = ''
      const row = method && inventorySurface.current?.querySelector(
        `tr[data-row-key="${CSS.escape(method)}"]`
      )
      // 分栏收起后列宽改变，原行上方的多行文字会重新排版。
      const position = rowPosition.current
      rowPosition.current = null
      if (row && position?.rpc === method) {
        window.scrollBy({ top: row.getBoundingClientRect().top - position.top, behavior: 'instant' })
      }
      const target = row || document.getElementById('integration-search')
      target?.focus({ preventScroll: true })
    })
  }
  const updateFilters = (values, replace = false) =>
    updateQuery({ ...values, page: query.rpc ? 1 : '' }, replace)
  const clearFilters = () => updateFilters({ domain: '', q: '', timing: '' })
  const permissionMap = permissionState.data?.associations || emptyPermissions
  const matches = useMemo(() => filterIntegrationEntries(entries, { domain: query.domain, q: query.q }), [query.domain, query.q])
  const byTiming = useMemo(() => Object.groupBy(matches, sequenceType), [matches])
  const filtered = query.timing === 'all' ? matches : byTiming[query.timing] || []
  const selected = readingCatalog
    ? entries.find((entry) => entry.key === query.rpc)
    : undefined
  const readingMethodFromDiagram = Boolean(selected && location.state?.flowReturnFrames?.at(-1)?.sourceContext?.integrationDiagram)
  const selectedPosition = selected && !readingChanges ? filtered.findIndex((entry) => entry.key === selected.key) : -1
  const pageSize = normalizeBusinessPageSize(params.get('pageSize'))
  const page = Math.min(
    selectedPosition >= 0 && !params.has('page')
      ? Math.floor(selectedPosition / pageSize) + 1 : query.page,
    Math.max(1, Math.ceil(filtered.length / pageSize))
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
  const operation = operationByMethod.get(selected?.key)
  const registeredScenarios = scenarios.filter((row) => row.methods.includes(selected?.key))
  // 投影一次返回整份报告。连续切换有场景的接口时只切换显示范围。
  const needsEvidence = readingEvidence || (query.detail === 'governance' && registeredScenarios.length > 0)
  useEffect(() => {
    if (!needsEvidence) {
      setEvidenceState({ loading: false, data: null, error: false })
      return undefined
    }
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
  }, [needsEvidence, evidenceReload])

  const scenarioStatus = (status) =>
    ({
      passed: evidenceState.data?.current ? '通过' : '历史通过',
      failed: '失败',
      skipped: '跳过',
      missing: '未执行或缺少完整结果',
    })[status]
  const evidenceActionLabel = evidenceState.error ? '重试关联场景证据' : '刷新关联场景证据'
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
      width: selected ? '100%' : '31%',
      render: (_, entry) => (
        <span className="erp-dev-integration__identity">
          <span>
            {entry.label || entry.method}
            <SequenceIcon entry={entry} />
          </span>
          <code>{entry.domain}.<wbr />{entry.method}</code>
        </span>
      ),
    },
    { title: '领域', dataIndex: 'domainLabel', width: '9%' },
    { title: '类别', key: 'kind', width: '10%', render: (_, entry) => <Tag>{entry.contract ? contractLabel(entry.contract) : '未登记合同'}</Tag> },
    { title: '权限与状态', key: 'permissions', width: '24%', render: (_, entry) => permissionText(entry) },
    { title: '调用用途', dataIndex: 'description', width: '26%', render: (description) => description || '用途未登记' },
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
      {readingChanges && menuPanel}
      <DevPageHeader
        className="erp-dev-integration__header"
        title={readingChanges ? (
          <Space align="center" size={10}>
            {menuTrigger}
            <SafetyCertificateOutlined aria-hidden="true" />
            <Typography.Title level={1}>{resolveDevWorkspaceTool(location.pathname, location.search).tool.label}</Typography.Title>
          </Space>
        ) : <Typography.Title level={1}>{DEV_INTEGRATION_TITLE}</Typography.Title>}
        showSharedReadingReturn={!readingMethodFromDiagram}
      >
        {query.view === 'inventory' ? (
          <DevPageRefresh
            label={permissionState.error ? '重试权限读取' : '刷新权限关联'}
            loading={permissionState.loading}
            onClick={() => setPermissionReload((value) => value + 1)}
          />
        ) : readingEvidence ? (
          <DevPageRefresh label="刷新场景证据" loading={evidenceState.loading} onClick={() => setEvidenceReload((value) => value + 1)} />
        ) : null}
        <DevReadingReturn />
      </DevPageHeader>

      <main className="erp-dev-integration__main">
        {accessView ? (
          <WorkbenchSurface kind="operations">
            <SlidingTabList
              className="erp-dev-integration__tabs"
              aria-label="接入核对内容"
              options={accessViews}
              value={accessView.value}
              onChange={(view) => updateQuery({ view, access: '' })}
            />
          </WorkbenchSurface>
        ) : null}
        <div
          className="erp-dev-integration__panel"
          role={accessView ? 'tabpanel' : undefined}
          id={accessView?.panelId}
          aria-labelledby={accessView?.tabId}
        >
          {readingCatalog ? (
            <ContractWorkspace readingChanges={readingChanges}>
              {readingChanges ? (
                <DevRPCContractReview
                  params={params}
                  onFilter={(values) => updateQuery(values, true)}
                  onOpenChange={(change) => openReportPanel({ change })}
                  onCloseChange={closeReportPanel}
                  availableMethods={availableMethods}
                  onOpenMethod={openReportMethod}
                />
              ) : (
                <div className="erp-dev-integration__inventory-surface" ref={inventorySurface}>
                  <WorkbenchSection flat className="erp-dev-integration__surface--catalog" aria-label="接口清单">
                    <div className="erp-workbench-records" data-table-scroll-scope="">
                      <BusinessOperationPanel
                        compact
                        actions={(
                          <ToolbarButton icon={<DownloadOutlined aria-hidden="true" />} onClick={exportInventory} disabled={filtered.length === 0}>导出目录</ToolbarButton>
                        )}
                        commandSummary={(
                          <>
                            <WorkbenchSectionHeading
                              title={<span aria-live="polite">接口清单 · {filtered.length} 项</span>}
                              description={(
                                <div className="erp-dev-integration__source" role="group" aria-label="权限来源">
                                  {permissionState.loading ? <span>正在读取登记开发库的权限关联。</span> : null}
                                  {permissionState.error ? <span role="alert">权限关联读取失败，当前不能判断是否已登记。</span> : null}
                                  {permissionState.data ? <DevTimestamp value={permissionState.data.readAt} action="权限登记读取于" /> : null}
                                </div>
                              )}
                            />
                            <div className="erp-dev-integration__filters erp-dev-integration__filter-controls">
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
                              <DevIntegrationDomainFilter
                                groups={domainOptions}
                                value={query.domain}
                                onChange={(domain) => updateFilters({ domain })}
                              />
                              <FilterChipGroup
                                label={<SequenceFilterLabel />}
                                aria-label="时序"
                                labelPlacement="inline"
                                options={Object.entries(sequenceLabels).map(([value, label]) => ({
                                  value, label, count: value === 'all' ? matches.length : byTiming[value]?.length || 0,
                                }))}
                                value={query.timing}
                                onChange={(timing) => updateFilters({ timing: timing === 'all' ? '' : timing })}
                              />
                              {query.domain || query.q || query.timing !== 'all' ? <ToolbarButton aria-label="重置筛选" onClick={clearFilters}>重置</ToolbarButton> : null}
                            </div>
                          </>
                        )}
                      />
                      <BusinessDataTable
                        rowKey="key"
                        rowClassName={(entry) => entry.key === selected?.key ? 'erp-dev-integration__row--selected' : ''}
                        onRow={(entry) => {
                          const expanded = entry.key === selected?.key
                          // 详情由 AppPanel 承载，宽屏停靠时仍保留 dialog 语义。
                          const row = recordDetailRow({ wide: false }, expanded, (trigger) => openMethod(entry.key, trigger))
                          return {
                            ...row,
                            'aria-selected': expanded,
                            onKeyDown: (event) => {
                              if (selected && event.target === event.currentTarget && event.key === 'Escape') {
                                event.preventDefault()
                                closeDetails()
                                return
                              }
                              row.onKeyDown(event)
                            },
                          }
                        }}
                        columns={selected ? columns.slice(0, 1) : columns}
                        dataSource={filtered}
                        scroll={{ x: selected ? '100%' : 780 }}
                        pagination={createBusinessTablePagination({
                          pagination: { current: page, pageSize },
                          total: filtered.length,
                          onChange: (nextPage, size) => updateQuery({
                            page: nextPage === 1 && !query.rpc ? '' : nextPage,
                            pageSize: size === DEFAULT_BUSINESS_PAGE_SIZE ? '' : size,
                          }),
                        })}
                        emptyDescription="没有匹配的接口，请调整或清除筛选"
                      />
                    </div>
                  </WorkbenchSection>
                </div>
              )}
              <AppPanel
                className="erp-dev-integration__drawer"
                panelRef={drawerPanel}
                title={(
                  <div className="erp-dev-integration__contract-title">
                    <h2>{selected?.label || selected?.method || '接口调用合同'}</h2>
                    {selected ? (
                      <>
                        <span>{selected.domainLabel}</span>
                        <Tag>{selected.contract ? contractLabel(selected.contract) : '未登记合同'}</Tag>
                      </>
                    ) : null}
                  </div>
                )}
                closable={{ placement: 'end', 'aria-label': '关闭接口合同' }}
                sidePanel={{ purpose: 'integration-contract', initialRatio: 0.7, min: 460, minOther: readingChanges ? 640 : 340 }}
                open={Boolean(selected)}
                onClose={closeDetails}
                afterOpenChange={afterContractTransition}
                destroyOnHidden
              >
                {selected ? (
                  <section className="erp-dev-integration__reader" aria-label="当前接口详情">
                    {readingMethodFromDiagram ? <DevReadingReturn sharedHeader /> : null}
                    <div className="erp-dev-integration__detail-identity">
                      <div className="erp-dev-integration__endpoint">
                        <span className="erp-dev-integration__method">
                          <code>{selected.key}</code>
                          <ClipboardCopyButton text={selected.key} label="完整方法名" />
                        </span>
                        <span className="erp-dev-integration__transport">
                          <strong>{RpcTransport.method}</strong>
                          <code>{integrationEndpoint(selected.domain, RpcTransport)}</code>
                          <span className="erp-dev-integration__note">JSON-RPC</span>
                        </span>
                      </div>
                      <p>{selected.description || '当前方法用途尚未登记。'}</p>
                    </div>
                    <div className="erp-dev-integration__detail">
                      {!readingChanges && selectedPosition < 0 ? (
                        <div className="erp-dev-integration__access-summary" role="status">
                          <span>当前接口不在筛选结果中。</span>
                          <ToolbarButton onClick={() => updateQuery({ domain: selected.domain, q: '', timing: '', page: '' })}>在清单中定位接口</ToolbarButton>
                        </div>
                      ) : null}
                      <SlidingTabList
                        className="erp-navigation-tabs erp-navigation-tabs--options erp-dev-integration__detail-tabs"
                        aria-label="接口详情资料"
                      >
                        {integrationDetailViews.map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            role="tab"
                            id={`integration-detail-tab-${key}`}
                            aria-controls={`integration-detail-panel-${key}`}
                            aria-selected={query.detail === key}
                            onClick={() => {
                              if (query.detail !== key) updateQuery({ detail: key, section: '' }, readingChanges)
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
                        {query.detail === 'sequence' ? (
                          sequenceType(selected) !== 'missing' ? (
                            <Suspense fallback={<p role="status">正在读取操作时序…</p>}>
                              <DevIntegrationSequence key={selected.key} entry={selected} operation={operation} />
                            </Suspense>
                          ) : (
                            <WorkbenchEmpty title="该接口暂无关联的操作时序" description="可在「调用与权限」核对已登记的页面和权限。" />
                          )
                        ) : query.detail === 'governance' ? (
                          <div className="erp-dev-integration__governance-detail">
                            <IntegrationRelations entry={selected} operation={operation} permissions={selectedPermissions} />
                            <section data-integration-section="permissions" tabIndex={-1} className={query.section === 'permissions' ? 'erp-dev-integration__section--target' : ''}>
                              <div className="erp-dev-integration__section-heading">
                                <h2>权限登记</h2>
                                {permissionState.loading || permissionState.error ? <Tag>{permissionText(selected)}</Tag> : null}
                              </div>
                              {permissionState.error ? <Button size="small" onClick={() => setPermissionReload((value) => value + 1)}>重试权限读取</Button> : null}
                              {selectedPermissions.map((permission) => (
                                <div key={permission.key} className="erp-dev-integration__permission-conditions">
                                  <strong>{permission.name}</strong> <code>{permission.key}</code>
                                  {[...new Set(permission.conditions)].map((condition) => <p key={condition}>{condition}</p>)}
                                </div>
                              ))}
                              {selected.contract?.kind === 'detail' ? (
                                <div className="erp-dev-integration__method-authorization">
                                  <WorkbenchMarkdown source={selected.contract.authorization} />
                                </div>
                              ) : permissionState.data && !selectedPermissions.length ? (
                                <p>未登记独立权限码，实际访问条件以服务端校验为准。</p>
                              ) : null}
                            </section>
                            <section data-integration-section="contract" tabIndex={-1} className={query.section === 'contract' ? 'erp-dev-integration__section--target' : ''}>
                              <h2>正式合同</h2>
                              {selected.contract?.kind === 'detail' ? (
                                <>
                                  {!selected.contract.documentation ? (
                                    <>
                                      <h3>入参与边界</h3>
                                      <WorkbenchMarkdown source={selected.contract.fields} />
                                    </>
                                  ) : null}
                                  <h3>并发与重试</h3>
                                  <WorkbenchMarkdown source={selected.contract.retry} />
                                </>
                              ) : (
                                <p>{selected.contract ? '未单独登记并发与重试规则，不能据此推定可重试。' : '未逐项登记，需核对所属处理逻辑与领域合同。'}</p>
                              )}
                              <div data-integration-section="access" tabIndex={-1} className={query.section === 'access' ? 'erp-dev-integration__section--target' : ''}>
                                <p>按正式合同鉴权 · 未关联实际适配器</p>
                                <DevReadingLink buttonType="default" fromLabel="接口合同" to={`${DEV_INTEGRATION_ROUTE}?view=guide&node=access`} directoryDestination={(href) => href === `${DEV_INTEGRATION_ROUTE}?view=guide&node=access`}>
                                  查看接入边界与鉴权规则
                                </DevReadingLink>
                              </div>
                            </section>
                            {registeredScenarios.length ? (
                              <section data-integration-section="evidence" tabIndex={-1} className={query.section === 'evidence' ? 'erp-dev-integration__section--target' : ''}>
                                <div className="erp-dev-integration__section-heading">
                                  <h2>验证依据</h2>
                                  <ToolbarButton loading={evidenceState.loading} onClick={() => setEvidenceReload((value) => value + 1)}>
                                    {evidenceActionLabel}
                                  </ToolbarButton>
                                </div>
                                {evidenceState.error ? <p role="alert">场景运行证据读取失败，请重试或到质量门禁核对。</p> : null}
                                {evidenceState.loading ? <p role="status">正在读取关联场景证据。</p> : null}
                                {registeredScenarios.map(({ test, label }) => {
                                  const result = evidenceState.data?.scenarios.find((row) => row.test === test && row.methods.includes(selected.key))
                                  return <p key={test}>{label}{evidenceState.data ? `：${scenarioStatus(result?.status || 'missing')}` : ''}</p>
                                })}
                                {evidenceState.data?.run ? (
                                  <p className="erp-dev-integration__note">
                                    {evidenceState.data.current ? '受测版本与当前工作区一致' : '历史证据，未覆盖当前工作区'}
                                    {evidenceState.data.run.finishedAt ? <DevTimestamp value={evidenceState.data.run.finishedAt} action=" · 运行完成于" /> : null}
                                  </p>
                                ) : null}
                                <p className="erp-dev-integration__note">关联场景不等于该接口全部参数和授权条件已验证。</p>
                              </section>
                            ) : null}
                          </div>
                        ) : (
                          <DevIntegrationCallDetails
                            key={`${selected.key}:${query.detail}`}
                            entry={selected}
                            showingExample={query.section === 'example'}
                            onExampleChange={(show) => {
                              if (show) {
                                const panel = drawerPanel.current?.querySelector('.erp-dev-integration__detail-panel')
                                fieldPosition.current = { rpc: selected.key, detail: query.detail, top: panel?.scrollTop || 0 }
                              }
                              updateQuery({ section: show ? 'example' : '' }, true)
                            }}
                            view={query.detail}
                            format={query.format}
                            onFormatChange={(format) => updateQuery({ format: format === 'json' ? '' : format }, readingChanges)}
                            onContract={() => updateQuery({ detail: 'governance', section: 'contract' }, readingChanges)}
                            exampleMemory={exampleMemory}
                          />
                        )}
                      </div>
                    </div>
                  </section>
                ) : null}
              </AppPanel>
              {query.rpc && !selected ? (
                <p role="status">
                  该接口未在当前生成物中登记。
                  <ToolbarButton onClick={closeDetails}>
                    清除选择
                  </ToolbarButton>
                </p>
              ) : null}
            </ContractWorkspace>
          ) : query.view === 'architecture' ? (
            <Suspense fallback={<p role="status">正在读取架构与数据…</p>}>
              <DevIntegrationArchitecture
                params={params}
                presentations={architecturePresentations.current}
                onPatch={updateQuery}
                systemReadingReturn={systemReadingReturn}
              />
            </Suspense>
          ) : readingEvidence ? (
            <WorkbenchSection className="erp-dev-integration__surface erp-dev-integration__evidence" title="接入场景与运行证据">
              <div className="erp-dev-integration__evidence-content">
                <p>场景通过只证明对应版本与操作。</p>
                <section
                  className="erp-dev-integration__table"
                  aria-label="模拟接入运行证据"
                >
                  <div className="erp-dev-integration__source">
                    <h3>模拟接入运行证据</h3>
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
                              ? '受测版本与当前工作区一致'
                              : '历史证据，未覆盖当前工作区'}
                            {evidenceState.data.run.repository
                              ? ` · 提交 ${evidenceState.data.run.repository.commit.slice(0, 12)} · 指纹 ${evidenceState.data.run.repository.fingerprint.slice(0, 12)}`
                              : ' · 缺少受测版本'}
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
                          { title: '关键操作时序', key: 'operations', render: (_, row) => <ScenarioOperations methods={row.methods} /> },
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
              <section className="erp-dev-integration__materials erp-dev-integration__materials-content" aria-label="接入方式与边界资料">
                <section className="erp-dev-integration__table erp-dev-integration__guide" aria-label="接入方式选择" ref={guideSurface}>
                  <h2>接入方式选择</h2>
                  {integrationGuide ? (
                    <>
                      <WorkbenchMarkdown source={integrationGuide.selectionSource} resolveLinkHref={resolveGuideHref} />
                      {integrationGuide.boundarySource ? <div className="erp-dev-integration__note"><WorkbenchMarkdown source={integrationGuide.boundarySource} resolveLinkHref={resolveGuideHref} /></div> : null}
                      <div className="erp-dev-integration__source">
                        <DevDocumentReferenceLink fromLabel="接入指引" path={INTEGRATION_GUIDE_DOCUMENT} headingId="接入方式选择--integration-selection">登记与验收说明</DevDocumentReferenceLink>
                        <DevDocumentReferenceLink fromLabel="接入指引" path={INTEGRATION_GUIDE_DOCUMENT} headingId="接入关系展示--integration-relationships">未实施的接入设计示例</DevDocumentReferenceLink>
                      </div>
                    </>
                  ) : <p role="status">接入方式选择指引缺失，请核对正式规范。</p>}
                </section>
                <section className="erp-dev-integration__table erp-dev-integration__relationships">
                  <DevIntegrationAccess boundary={integrationBoundary} />
                </section>
                <section className="erp-dev-reading-section erp-dev-integration__graph">
                  <h3>接入边界图</h3>
                  <div className="erp-dev-project-relationships">
                    <DevProjectGraphView graph={graph} selectedNodeId={query.node} onNodeSelect={selectNode} />
                  </div>
                </section>
              </section>
            </>
          )}
        </div>
      </main>

    </div>
  )
}
