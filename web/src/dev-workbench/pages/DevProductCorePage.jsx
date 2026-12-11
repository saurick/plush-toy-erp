import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { CloseOutlined } from '@ant-design/icons'
import { Alert, Button, Tag, Typography } from 'antd'
import { Navigate, useLocation, useSearchParams } from 'react-router-dom'
import AppTable from '@/common/components/table/AppTable.jsx'
import SearchInput from '@/common/components/SearchInput'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import DevStaticGuidance from '../components/DevStaticGuidance.jsx'
import { WorkbenchSection, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import DevProductCoreRelations from '../components/DevProductCoreRelations.jsx'
import { DevDocumentReferenceLink, DevReadingReturn } from '../components/DevReadingNavigation.jsx'
import DevProductCoreChanges from './DevProductCoreChanges.jsx'
import { DEV_PRODUCT_CORE_PANELS } from '../config/devWorkspaceTools.mjs'
import { devFlowExplorerChainURL, devFlowExplorerFocusURL, devFlowExplorerLibraryURL } from '../config/devRoutes.mjs'
import {
  DEV_PRODUCT_CORE_MEMBERSHIP_ALL,
  DEV_PRODUCT_CORE_MEMBERSHIP_ORDER,
  DEV_PRODUCT_CORE_SOURCE_PATH,
  buildProductCoreSummary,
  filterProductCoreCapabilities,
  normalizeProductCoreMembership,
  parseProductCoreCapabilities,
  resolveProductCoreCapability,
} from '../config/devProductCore.mjs'
import '../styles/dev-product-core.css'

const { Text, Title } = Typography
const CATALOG_VIEW_ID = 'dev-product-core-catalog'
const CAPABILITY_DETAIL_ID = `${CATALOG_VIEW_ID}-capability-detail`
const capabilityButtonId = (key) => `${CATALOG_VIEW_ID}-${key}`

const STATUS_COLOR_BY_MEMBERSHIP = Object.freeze({
  entered: 'success',
  partial: 'warning',
  excluded: 'default',
  unknown: 'error',
})

const productCoreSource = import.meta.glob(
  '../../../../docs/product/产品能力进度台账.md',
  {
    eager: true,
    import: 'default',
    query: '?raw',
  }
)

function getProductCoreSource() {
  return (
    productCoreSource['../../../../docs/product/产品能力进度台账.md'] ||
    Object.values(productCoreSource)[0] ||
    ''
  )
}

function currentCatalogSearch(location) {
  // The browser URL already contains earlier filter changes while the router renders the next view.
  return new URLSearchParams(window.location.pathname === location.pathname ? window.location.search : location.search)
}

export default function DevProductCorePage() {
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const view = searchParams.get('view') === 'changes' ? 'changes' : 'catalog'
  const showCatalog = view === 'catalog'
  const legacyCatalog = searchParams.get('catalog')
  const legacyChain = searchParams.get('chain')
  const legacyNode = searchParams.get('node')
  const capabilitySearch = useRef(null)
  const source = useMemo(() => getProductCoreSource(), [])
  const capabilities = useMemo(
    () => parseProductCoreCapabilities(source),
    [source]
  )
  const summary = useMemo(
    () => buildProductCoreSummary(capabilities),
    [capabilities]
  )
  const requestedMembership = searchParams.get('status') || ''
  const membership = normalizeProductCoreMembership(requestedMembership)
  const requestedStatus = searchParams.get('ledger_status') || ''
  const keyword = searchParams.get('q') || ''
  const statuses = useMemo(() => [...new Set(capabilities.map(({ status }) => status).filter(Boolean))], [capabilities])
  const ledgerStatus = statuses.includes(requestedStatus) ? requestedStatus : ''
  const filteredCapabilities = useMemo(
    () => filterProductCoreCapabilities(capabilities, { membership, status: ledgerStatus, keyword }),
    [capabilities, keyword, ledgerStatus, membership]
  )
  const requestedCapability = searchParams.get('capability') || ''
  const selectedCapability = resolveProductCoreCapability(filteredCapabilities, requestedCapability)
  const detailToFocus = useRef(null)
  const membershipOptions = useMemo(() => DEV_PRODUCT_CORE_MEMBERSHIP_ORDER.flatMap((key) => {
    const match = capabilities.find(({ membershipKey }) => membershipKey === key)
    return match ? [{ value: key, label: match.membership }] : []
  }), [capabilities])

  useEffect(() => {
    if (!showCatalog || legacyCatalog === 'map' || legacyCatalog === 'nodes') return
    const invalidMembership = requestedMembership && requestedMembership !== membership
    const invalidStatus = requestedStatus && !ledgerStatus
    const invalidCapability = requestedCapability && selectedCapability?.capability !== requestedCapability
    if (!invalidMembership && !invalidStatus && !invalidCapability) return
    const nextParams = new URLSearchParams(searchParams)
    if (invalidMembership) nextParams.delete('status')
    if (invalidStatus) nextParams.delete('ledger_status')
    if (invalidCapability) nextParams.delete('capability')
    setSearchParams(nextParams, { replace: true, state: location.state })
  }, [showCatalog, legacyCatalog, membership, requestedMembership, ledgerStatus, requestedStatus, requestedCapability, selectedCapability, searchParams, setSearchParams, location.state])

  useLayoutEffect(() => {
    if (!showCatalog || !selectedCapability || detailToFocus.current !== selectedCapability.key) return
    detailToFocus.current = null
    document.getElementById(CAPABILITY_DETAIL_ID)?.focus()
  }, [selectedCapability, showCatalog])

  const changeView = useCallback((nextView) => {
    if (nextView === view) return
    const next = currentCatalogSearch(location)
    if (nextView === 'changes') next.set('view', 'changes')
    else {
      next.delete('view')
      if (['map', 'nodes'].includes(next.get('catalog'))) {
        for (const key of ['catalog', 'chain', 'node']) next.delete(key)
      }
    }
    setSearchParams(next, { state: location.state })
  }, [view, location, setSearchParams])
  const changeFilter = (key, value) => {
    const nextParams = currentCatalogSearch(location)
    if (value?.trim()) nextParams.set(key, value)
    else nextParams.delete(key)
    setSearchParams(nextParams, { replace: key === 'q', state: location.state, preventScrollReset: true })
  }

  const handleReset = () => {
    const nextParams = currentCatalogSearch(location)
    for (const key of ['q', 'status', 'ledger_status', 'capability']) nextParams.delete(key)
    setSearchParams(nextParams, { state: location.state })
    requestAnimationFrame(() => capabilitySearch.current?.focus({ preventScroll: true }))
  }

  const selectCapability = (item) => {
    if (item === selectedCapability) {
      document.getElementById(CAPABILITY_DETAIL_ID)?.focus()
      return
    }
    detailToFocus.current = item.key
    const nextParams = currentCatalogSearch(location)
    nextParams.set('capability', item.capability)
    setSearchParams(nextParams, { state: location.state, preventScrollReset: true })
  }

  const closeCapability = () => {
    const nextParams = currentCatalogSearch(location)
    nextParams.delete('capability')
    setSearchParams(nextParams, { replace: true, state: location.state, preventScrollReset: true })
    requestAnimationFrame(() => {
      const target = document.getElementById(capabilityButtonId(selectedCapability.key)) || capabilitySearch.current
      target?.focus()
    })
  }

  const hasActiveFilter = membership !== DEV_PRODUCT_CORE_MEMBERSHIP_ALL || Boolean(ledgerStatus || keyword.trim())
  const capabilityColumns = [
    {
      title: '产品能力',
      dataIndex: 'capability',
      width: '24%',
      render: (name, item) => (
        <Button
          id={capabilityButtonId(item.key)}
          className="erp-dev-product-core-capability-button"
          type="link"
          aria-expanded={item === selectedCapability}
          aria-controls={item === selectedCapability ? CAPABILITY_DETAIL_ID : undefined}
          onClick={() => selectCapability(item)}
        >
          {name}
        </Button>
      ),
    },
    {
      title: '台账状态',
      dataIndex: 'status',
      width: 112,
      render: (status, item) => <Tag color={STATUS_COLOR_BY_MEMBERSHIP[item.membershipKey]}>{status || '待核对'}</Tag>,
    },
    { title: '内核归属', dataIndex: 'membership', width: 112 },
    { title: '当前可用范围', dataIndex: 'availableScope', render: (scope) => scope || '—' },
  ]

  if (showCatalog && legacyCatalog === 'nodes') {
    return <Navigate replace state={location.state} to={devFlowExplorerLibraryURL({ chain: legacyChain, node: legacyNode })} />
  }
  if (showCatalog && legacyCatalog === 'map') {
    return <Navigate replace state={location.state} to={legacyNode ? devFlowExplorerFocusURL(legacyNode) : devFlowExplorerChainURL(legacyChain || 'all')} />
  }

  return (
    <div className="erp-dev-product-core-page erp-dev-workspace-page erp-dev-tool-page">
      <DevPageNav />
      <DevReadingReturn />
      <DevPageHeader
        title={<Title level={1}>能力与变更</Title>}
        onWorkspaceViewChange={({ search }, active) => {
          if (!active) changeView(search ? 'changes' : 'catalog')
          return true
        }}
      />

      <main>
        <div
          id={DEV_PRODUCT_CORE_PANELS.catalog.panelId}
          className="erp-dev-product-core-shell"
          role="tabpanel"
          aria-labelledby={DEV_PRODUCT_CORE_PANELS.catalog.tabId}
          hidden={!showCatalog}
        >
          <div className="erp-dev-product-core-list">
            <WorkbenchToolbar
              className="erp-dev-product-core-toolbar"
              role="group"
              aria-label="能力清单筛选"
              tools={<Button disabled={!hasActiveFilter} onClick={handleReset}>清除筛选</Button>}
            >
              <SearchInput
                ref={capabilitySearch}
                allowClear
                aria-label="搜索产品能力"
                placeholder="搜索能力、范围或边界"
                searchHint="可搜索能力名称、当前可用范围、状态和当前边界"
                value={keyword}
                onSearch={(value) => changeFilter('q', value)}
              />
              <AppSelect
                aria-label="台账状态"
                placeholder="全部台账状态"
                value={ledgerStatus || undefined}
                options={statuses.map((value) => ({ value, label: value }))}
                onChange={(value) => changeFilter('ledger_status', value)}
              />
              <AppSelect
                aria-label="内核归属"
                placeholder="全部内核归属"
                value={membership === DEV_PRODUCT_CORE_MEMBERSHIP_ALL ? undefined : membership}
                options={membershipOptions}
                onChange={(value) => changeFilter('status', value)}
              />
              <Text className="erp-dev-product-core-result-count" type="secondary" aria-live="polite">
                {filteredCapabilities.length}{filteredCapabilities.length !== summary.total ? ` / ${summary.total}` : ''} 项
              </Text>
            </WorkbenchToolbar>
            {capabilities.length === 0 ? (
              <Alert
                type="error"
                showIcon
                message="暂时无法读取产品能力台账"
                description="请核对来源文件中的表格格式与状态。"
              />
            ) : (
              <div className="erp-dev-product-core-inventory">
                <WorkbenchSection flat className="erp-dev-product-core-results" aria-label="产品能力清单">
                  <AppTable
                    className="erp-dev-product-core-table"
                    rowKey="key"
                    size="small"
                    columns={capabilityColumns}
                    dataSource={filteredCapabilities}
                    tableLayout="fixed"
                    scroll={{ x: 600 }}
                    pagination={false}
                    locale={{ emptyText: '没有匹配的产品能力' }}
                    onRow={(item) => ({
                      'data-membership': item.membershipKey,
                      'data-capability-selected': item === selectedCapability || undefined,
                      onClick: (event) => {
                        if (!event.target.closest('button') && document.getSelection()?.isCollapsed !== false) selectCapability(item)
                      },
                    })}
                  />
                </WorkbenchSection>
                {selectedCapability ? (
                  <WorkbenchSection
                    id={CAPABILITY_DETAIL_ID}
                    className="erp-dev-product-core-detail"
                    aria-label="当前能力详情"
                    tabIndex={-1}
                    title={selectedCapability.capability}
                    actions={<Button type="text" icon={<CloseOutlined aria-hidden="true" />} aria-label="收起能力详情" onClick={closeCapability}>收起</Button>}
                    onKeyDown={(event) => {
                      if (event.key !== 'Escape') return
                      event.stopPropagation()
                      closeCapability()
                    }}
                  >
                    <section>
                      <Title level={3}>当前可用范围</Title>
                      <p>{selectedCapability.availableScope || '台账尚未说明。'}</p>
                    </section>
                    <section>
                      <Title level={3}>当前边界</Title>
                      <p>{selectedCapability.boundary || '台账尚未说明。'}</p>
                    </section>
                    <DevProductCoreRelations capability={selectedCapability.capability} capabilities={capabilities} />
                    <DevDocumentReferenceLink path={DEV_PRODUCT_CORE_SOURCE_PATH} target="_blank" rel="noopener noreferrer">产品能力进度台账</DevDocumentReferenceLink>
                  </WorkbenchSection>
                ) : null}
              </div>
            )}

            <DevStaticGuidance title="状态说明">
              <Text>{summary.boundary}</Text>
            </DevStaticGuidance>
          </div>
        </div>
        <div
          id={DEV_PRODUCT_CORE_PANELS.changes.panelId}
          className="erp-dev-product-core-shell"
          role="tabpanel"
          aria-labelledby={DEV_PRODUCT_CORE_PANELS.changes.tabId}
          hidden={showCatalog}
        >
          <DevProductCoreChanges active={!showCatalog} />
        </div>
      </main>
    </div>
  )
}
