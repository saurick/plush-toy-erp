import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppstoreOutlined, CloseOutlined } from '@ant-design/icons'
import { Alert, Button, Tag, Typography } from 'antd'
import { useLocation, useSearchParams } from 'react-router-dom'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import SearchInput from '@/common/components/SearchInput'
import FilterChip from '@/common/components/navigation/FilterChip'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import DevStaticGuidance from '../components/DevStaticGuidance.jsx'
import DevTaskNav from '../components/DevTaskNav.jsx'
import { DirectoryHeader, DirectoryGroup, DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import { WorkbenchReading } from '../components/WorkbenchPattern.jsx'
import DevProductCoreRelations from '../components/DevProductCoreRelations.jsx'
import { DevReadingReturn } from '../components/DevReadingNavigation.jsx'
import DevProductCoreChanges from './DevProductCoreChanges.jsx'
import {
  DEV_PRODUCT_CORE_MEMBERSHIP_ALL,
  DEV_PRODUCT_CORE_MEMBERSHIP_ORDER,
  DEV_PRODUCT_CORE_STATUS_PRESENTATION,
  buildProductCoreSummary,
  filterProductCoreCapabilities,
  normalizeProductCoreMembership,
  parseProductCoreCapabilities,
  resolveProductCoreCapability,
} from '../config/devProductCore.mjs'
import '../styles/dev-product-core.css'

const { Text, Title } = Typography
const DevProductCoreCatalogReader = lazy(() => import('./DevProductCoreCatalogReader.jsx'))

const VIEW_NAV_ID = 'dev-product-core-view'
const PRODUCT_CORE_VIEWS = [
  { value: 'catalog', label: '能力目录' },
  { value: 'changes', label: '需求变更' },
]
const CATALOG_VIEW_ID = 'dev-product-core-catalog'
const CATALOG_VIEWS = [
  { value: 'map', label: '业务地图' },
  { value: 'list', label: '能力清单' },
  { value: 'nodes', label: '标准节点库' },
]

const STATUS_COLOR_BY_MEMBERSHIP = Object.freeze({
  entered: 'success',
  partial: 'warning',
  excluded: 'default',
  unknown: 'error',
})

const MEMBERSHIP_PRESENTATION = Object.freeze(
  Object.fromEntries(
    Object.values(DEV_PRODUCT_CORE_STATUS_PRESENTATION).map((item) => [
      item.key,
      item,
    ])
  )
)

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

export default function DevProductCorePage() {
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const view = searchParams.get('view') === 'changes' ? 'changes' : 'catalog'
  const showCatalog = view === 'catalog'
  const catalogView = CATALOG_VIEWS.find(({ value }) => value === searchParams.get('catalog'))?.value ||
    (['capability', 'status', 'q'].some((key) => searchParams.has(key)) ? 'list' : 'map')
  const showList = showCatalog && catalogView === 'list'
  const showReader = showCatalog && !showList
  const [readerVisited, setReaderVisited] = useState(showReader)
  useEffect(() => { if (showReader) setReaderVisited(true) }, [showReader])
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
  const keyword = searchParams.get('q') || ''
  const filteredCapabilities = useMemo(
    () => filterProductCoreCapabilities(capabilities, { membership, keyword }),
    [capabilities, keyword, membership]
  )
  const requestedCapability = searchParams.get('capability') || ''
  const selectedCapability = resolveProductCoreCapability(filteredCapabilities, requestedCapability)
  const detailOpener = useRef(null)
  const capabilityGroups = useMemo(
    () => [...DEV_PRODUCT_CORE_MEMBERSHIP_ORDER, 'unknown']
      .map((key) => ({ key, items: filteredCapabilities.filter((item) => item.membershipKey === key) }))
      .filter((group) => group.items.length),
    [filteredCapabilities]
  )
  const filterOptions = useMemo(
    () => [
      {
        key: DEV_PRODUCT_CORE_MEMBERSHIP_ALL,
        label: '全部能力',
        count: summary.total,
      },
      ...DEV_PRODUCT_CORE_MEMBERSHIP_ORDER.map((key) => ({
        key,
        label: MEMBERSHIP_PRESENTATION[key]?.membership || '状态待核对',
        count: summary.counts[key] || 0,
      })),
    ],
    [summary.counts, summary.total]
  )

  useEffect(() => {
    if (!showList) return
    const invalidMembership = requestedMembership && requestedMembership !== membership
    const invalidCapability = requestedCapability && selectedCapability?.capability !== requestedCapability
    if (!invalidMembership && !invalidCapability) return
    const nextParams = new URLSearchParams(searchParams)
    if (invalidMembership) nextParams.delete('status')
    if (invalidCapability) nextParams.delete('capability')
    setSearchParams(nextParams, { replace: true, state: location.state })
  }, [showList, membership, requestedMembership, requestedCapability, selectedCapability, searchParams, setSearchParams, location.state])

  const changeView = useCallback((nextView) => {
    if (nextView === view) return
    const next = new URLSearchParams(searchParams)
    if (nextView === 'changes') next.set('view', 'changes')
    else next.delete('view')
    setSearchParams(next, { state: location.state })
  }, [view, searchParams, setSearchParams, location.state])
  const changeCatalogView = (nextView) => {
    if (nextView === catalogView) return
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('catalog', nextView)
    setSearchParams(nextParams, { state: location.state, preventScrollReset: true })
  }

  const handleMembershipChange = (nextMembership) => {
    const nextParams = new URLSearchParams(searchParams)
    if (nextMembership === DEV_PRODUCT_CORE_MEMBERSHIP_ALL) {
      nextParams.delete('status')
    } else {
      nextParams.set('status', nextMembership)
    }
    setSearchParams(nextParams, { state: location.state })
  }

  const handleKeywordSearch = (nextKeyword) => {
    const nextParams = new URLSearchParams(searchParams)
    if (nextKeyword.trim()) {
      nextParams.set('q', nextKeyword)
    } else {
      nextParams.delete('q')
    }
    setSearchParams(nextParams, { replace: true, state: location.state })
  }

  const handleReset = () => {
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('catalog', 'list')
    for (const key of ['q', 'status', 'capability']) nextParams.delete(key)
    setSearchParams(nextParams, { state: location.state })
  }

  const selectCapability = (item, event) => {
    if (item === selectedCapability) return
    detailOpener.current = event.currentTarget
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('capability', item.capability)
    setSearchParams(nextParams, { state: location.state })
  }

  const closeCapability = () => {
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('capability')
    setSearchParams(nextParams, { replace: true, state: location.state })
    requestAnimationFrame(() => {
      const target = detailOpener.current?.isConnected
        ? detailOpener.current : capabilitySearch.current
      target?.focus({ preventScroll: true })
    })
  }

  const hasActiveFilter =
    membership !== DEV_PRODUCT_CORE_MEMBERSHIP_ALL || Boolean(keyword.trim())

  return (
    <div className="erp-dev-product-core-page erp-dev-workspace-page erp-dev-tool-page">
      <DevPageNav />
      <DevReadingReturn />
      <DevPageHeader
        title={
          <div className="erp-dev-product-core-header__copy">
            <span className="erp-dev-product-core-header__icon" aria-hidden="true">
              <AppstoreOutlined />
            </span>
            <Title level={1}>
              能力与变更
            </Title>
          </div>
        }
        primaryNavigation
        navigation={(
          <DevTaskNav
            ariaLabel="能力与变更视图"
            idPrefix={VIEW_NAV_ID}
            items={PRODUCT_CORE_VIEWS}
            value={view}
            onChange={changeView}
            compact
            level="primary"
          />
        )}
      >
        {showList ? (
          <div className="erp-dev-product-core-toolbar">
            <div
              className="erp-dev-product-core-filters"
              role="group"
              aria-label="按产品能力归属筛选"
            >
              {filterOptions.map((option) => {
                const isActive = membership === option.key
                return (
                  <FilterChip
                    key={option.key}
                    selected={isActive}
                    count={option.count}
                    onClick={() => handleMembershipChange(option.key)}
                  >
                    {option.label}
                  </FilterChip>
                )
              })}
            </div>
            <div className="erp-dev-product-core-toolbar__actions">
              <SearchInput
                ref={capabilitySearch}
                allowClear
                aria-label="搜索产品能力"
                placeholder="搜索能力、范围或边界"
                searchHint="可搜索能力名称、当前可用范围、状态和当前边界"
                value={keyword}
                onSearch={handleKeywordSearch}
              />
              <Text
                className="erp-dev-product-core-result-count"
                type="secondary"
                aria-live="polite"
              >
                {filteredCapabilities.length} 项
              </Text>
              <Button disabled={!hasActiveFilter} onClick={handleReset}>
                清除筛选
              </Button>
            </div>
          </div>
        ) : null}
      </DevPageHeader>

      <main>
        <div
          id={`${VIEW_NAV_ID}-panel-catalog`}
          className="erp-dev-product-core-shell"
          role="tabpanel"
          aria-labelledby={`${VIEW_NAV_ID}-tab-catalog`}
          hidden={!showCatalog}
        >
          <DevTaskNav
            ariaLabel="能力目录内容"
            idPrefix={CATALOG_VIEW_ID}
            compact
            items={CATALOG_VIEWS}
            value={catalogView}
            onChange={changeCatalogView}
          />
          <div
            id={`${CATALOG_VIEW_ID}-panel-${catalogView === 'nodes' ? 'nodes' : 'map'}`}
            role="tabpanel"
            aria-labelledby={`${CATALOG_VIEW_ID}-tab-${catalogView === 'nodes' ? 'nodes' : 'map'}`}
            hidden={!showReader}
          >
            {readerVisited || showReader ? (
              <Suspense fallback={<p role="status">正在读取业务链与节点…</p>}>
                <DevProductCoreCatalogReader active={showReader} catalogView={catalogView === 'nodes' ? 'nodes' : 'map'} onCatalogViewChange={changeCatalogView} />
              </Suspense>
            ) : null}
          </div>
          <div id={`${CATALOG_VIEW_ID}-panel-list`} role="tabpanel" aria-labelledby={`${CATALOG_VIEW_ID}-tab-list`} hidden={!showList}>
            {capabilities.length === 0 ? (
              <Alert
                type="error"
                showIcon
                message="暂时无法读取产品能力台账"
                description="请核对来源文件中的表格格式与状态。"
              />
          ) : (
            <WorkbenchReading
              className="erp-dev-product-core-inventory"
              label="产品能力目录"
              detailLabel="当前能力详情"
              detailVisible={Boolean(selectedCapability)}
              catalog={filteredCapabilities.length > 0 ? (
                <div className="erp-directory-list erp-dev-product-core-groups">
                  <DirectoryHeader>
                    <strong>产品能力目录</strong>
                  </DirectoryHeader>
                  {capabilityGroups.map((group) => (
                    <DirectoryGroup
                      key={group.key}
                      className="erp-dev-product-core-group"
                      data-membership={group.key}
                      branchAs="ul"
                      label={<span>{group.items[0].membership}</span>}
                    >
                      {group.items.map((item) => (
                        <li key={item.key}>
                          <DirectoryItem
                            aria-pressed={selectedCapability?.key === item.key}
                            onClick={(event) => selectCapability(item, event)}
                          >
                            <span>{item.capability}</span>
                          </DirectoryItem>
                        </li>
                      ))}
                    </DirectoryGroup>
                  ))}
                </div>
              ) : (
                <div className="erp-dev-product-core-empty">
                  <Empty
                    description="没有匹配的产品能力"
                  />
                </div>
              )}
            >
              {selectedCapability ? (
                <div
                  className="erp-dev-product-core-detail"
                  onKeyDown={(event) => {
                    if (event.key !== 'Escape') return
                    event.stopPropagation()
                    closeCapability()
                  }}
                >
                  <header className="erp-dev-product-core-detail__heading">
                    <Title level={2}>{selectedCapability.capability}</Title>
                    <Button type="text" icon={<CloseOutlined aria-hidden="true" />} aria-label="收起能力详情" onClick={closeCapability}>收起</Button>
                  </header>
                  <Tag color={STATUS_COLOR_BY_MEMBERSHIP[selectedCapability.membershipKey]}>{selectedCapability.membership}</Tag>
                  <section>
                    <Title level={3}>当前可用范围</Title>
                    <ul>{selectedCapability.availableScope.split('；').map((text, index) => <li key={index}>{text}</li>)}</ul>
                  </section>
                  <section className="erp-dev-product-core-detail__boundary">
                    <Title level={3}>当前边界</Title>
                    <p>{selectedCapability.boundary}</p>
                  </section>
                  <DevProductCoreRelations capability={selectedCapability.capability} capabilities={capabilities} />
                </div>
              ) : null}
            </WorkbenchReading>
          )}

            <DevStaticGuidance title="状态说明">
              <Text>进入 Product Core 不等于已发布或已验收。</Text>
              <Text>{summary.boundary}</Text>
            </DevStaticGuidance>
          </div>
        </div>
        <div
          id={`${VIEW_NAV_ID}-panel-changes`}
          className="erp-dev-product-core-shell"
          role="tabpanel"
          aria-labelledby={`${VIEW_NAV_ID}-tab-changes`}
          hidden={showCatalog}
        >
          <DevProductCoreChanges active={!showCatalog} />
        </div>
      </main>
    </div>
  )
}
