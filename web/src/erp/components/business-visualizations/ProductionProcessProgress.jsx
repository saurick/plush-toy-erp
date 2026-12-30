import React, { useMemo, useRef } from 'react'
import { Button, Radio, Tag } from 'antd'
import { useOverlayScope } from '@/common/components/overlay/OverlayScopeContext.mjs'
import { ProductionOrderStatus } from '../../../common/consts/statuses.generated.mjs'
import RemoteReferenceSelect from '../RemoteReferenceSelect.jsx'
import { BusinessCopyField } from '../business-list/BusinessCopyButton.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import {
  BusinessOperationPanel, SelectionActionBar, SelectionClearAction, BusinessActionTooltip,
  BusinessSearchInput,
} from '../business-list/BusinessListLayout.jsx'
import BusinessStatusFilter from '../business-list/BusinessStatusFilter.jsx'
import { paginateVisualizationRows } from '../../utils/businessVisualizationModels.mjs'
import { normalizeVisualizationPageSize, VISUALIZATION_PAGE_SIZE_OPTIONS } from '@/common/utils/pagination.mjs'
import {
  buildProductionProcessRows,
  buildProductionProcessFilters,
  filterProductionProcessItems,
} from '../../utils/productionProcessWorkspace.mjs'
import {
  BusinessVisualizationFrame,
  VisualizationState,
  VisualizationPagination,
} from './BusinessVisualizationFrame.jsx'
import ProductIdentity from '../master-data/ProductIdentity.jsx'
import ProductionProcessDrawer from './ProductionProcessDrawer.jsx'

const ORDER_STATUS_LABELS = Object.freeze({
  [ProductionOrderStatus.RELEASED]: '生产中',
  [ProductionOrderStatus.CLOSED]: '已关闭',
})
const VIEWS = [
  { value: 'current', label: '当前事项' },
  { value: 'matrix', label: '工序对照' },
]

function productionOrderOption(order) {
  return { value: order.id, label: `${order.order_no} · ${ORDER_STATUS_LABELS[order.status]}` }
}

function processSummary(item) {
  if (item.current) return item.current.title
  if (!item.steps.length) return '尚未形成在制工序'
  return item.steps.every((step) => step.state.key === 'done')
    ? '本产品工序已完成'
    : '等待前道移交，暂未形成当前批次'
}

function ProcessProduct({ item, onOpen }) {
  return (
    <ProductIdentity productId={item.productID} name={item.productName} compact>
      {onOpen ? (
        <Button
          type="link"
          size="small"
          disabled={!item.steps.length}
          onClick={onOpen}
          aria-label={`查看${item.productName}生产进度`}
          title={item.productName}
        >
          <span className="erp-production-process__product-name">{item.productName}</span>
        </Button>
      ) : <span className="erp-production-process__product-name">{item.productName}</span>}
      <small>
        {[item.productCode, item.skuCode].filter(Boolean).join(' · ') ||
          `第 ${item.lineNo} 行`}
      </small>
      <small>
        计划 {item.plannedQuantity} {item.unitName}
      </small>
    </ProductIdentity>
  )
}

export default function ProductionProcessProgress({
  aggregates,
  selectedOrderID,
  loading,
  error,
  onRetry,
  onSelectOrder,
  onOpenOrder,
  onOpenInspection,
  onOpenRecord,
  onOpenExceptions,
  canHandle = () => false,
  switcher,
  viewState = {},
  onViewStateChange,
}) {
  const items = useMemo(() => buildProductionProcessRows(aggregates), [aggregates])
  const visible = useOverlayScope()?.visible !== false
  const returnFocus = useRef(null)
  const selectedOrder = selectedOrderID ? aggregates[0]?.productionOrder : null
  const options = selectedOrder ? [productionOrderOption(selectedOrder)] : []
  const filter = viewState.filter || 'all'
  const layout = viewState.layout === 'matrix' ? 'matrix' : 'current'
  const searchMatches = filterProductionProcessItems(items, {
    query: viewState.query,
  })
  const filters = buildProductionProcessFilters(searchMatches)
  const counts = Object.fromEntries(
    filters
      .filter((entry) => entry.key !== 'all')
      .map((entry) => [entry.key, entry.count])
  )
  // Product lines can have parallel matters; the all count is not their sum.
  const statusOptions = filters.map((entry) => ({
    value: entry.key === 'all' ? '' : entry.key,
    label: entry.label,
  }))
  const filtered = filterProductionProcessItems(searchMatches, {
    filter,
  })
  const pageSize = normalizeVisualizationPageSize(viewState.pageSize)
  const selectedIndex = filtered.findIndex((item) => item.id === viewState.itemID)
  // 办理返回后优先定位重排后的原行，手动翻页或筛选即解除定位。
  const page = selectedIndex >= 0 ? Math.floor(selectedIndex / pageSize) + 1 : viewState.page
  const pagination = paginateVisualizationRows(filtered, page, pageSize)
  const selectedItem = filtered[selectedIndex]
  const selectedStep = selectedItem?.steps.find(
    (step) => step.id === viewState.stepID
  )
  const change = (patch) => onViewStateChange?.({ ...viewState, ...patch })
  const changePage = (patch) => change({ itemID: null, stepID: null, ...patch })
  const open = (item, step, event) => {
    const target = step || item.currentStep
    if (!target) return
    returnFocus.current = event?.currentTarget || document.activeElement
    change({ itemID: item.id, stepID: target.id })
  }
  const available = (matter) => {
    if (!matter || matter.allowedForOrder === false) return false
    if (matter.target === 'wip') {
      return Boolean(onOpenOrder && canHandle(matter))
    }
    if (matter.target === 'inspection') {
      return Boolean(onOpenInspection && matter.recordID)
    }
    if (matter.target === 'record') {
      return Boolean(onOpenRecord && matter.recordID)
    }
    if (matter.target === 'exceptions') return Boolean(onOpenExceptions)
    return false
  }
  const act = (matter) => {
    if (!available(matter)) return
    const product = items.find((item) => item.matters.includes(matter))
    if (!product) return
    change({ itemID: product.id, stepID: null })
    if (matter.target === 'wip') {
      onOpenOrder(product.orderID, matter.batchID, matter.action)
    }
    if (matter.target === 'inspection') onOpenInspection(matter.recordID)
    if (matter.target === 'record') onOpenRecord(matter.recordID)
    if (matter.target === 'exceptions') onOpenExceptions(product.orderID)
  }
  const active = !loading && !error && layout === 'current' ? selectedItem : null
  const matter = active?.current
  const handle = available(matter)
  const select = (item) => change({ itemID: item?.id || null, stepID: null, page: pagination.page })
  return (
    <section
      className="erp-production-process"
      aria-label="生产执行"
      aria-busy={loading || undefined}
    >
      {switcher}
      <BusinessOperationPanel
        hidden={!visible}
        inWorkspace
        lineage={{ pageKey: 'production-progress', viewKey: 'process' }}
        compact
        filters={
          <>
            <BusinessStatusFilter
              inline
              aria-label="生产产品事项"
              value={filter === 'all' ? '' : filter}
              options={statusOptions}
              counts={counts}
              allCount={searchMatches.length}
              allLabel="全部产品"
              loading={loading || Boolean(error)}
              onChange={(value) => changePage({ filter: value || 'all', page: 1 })}
            />
            <BusinessSearchInput
              aria-label="搜索生产产品或规格"
              placeholder="搜生产单号、产品或规格"
              searchHint="可搜索生产单号、产品名称、产品编码和规格编码"
              allowClear
              value={viewState.query || ''}
              onSearch={(value) => changePage({ query: value, page: 1 })}
            />
          </>
        }
        actions={
          <div className="erp-business-visual-switch erp-production-process__layout">
            <Segmented
              hierarchy="secondary"
              aria-label="生产执行展示方式"
              options={VIEWS}
              value={layout}
              onChange={(value) => change({ layout: value })}
            />
          </div>
        }
      >
        <div
          className="erp-production-process__order-context"
          role="group"
          aria-label="当前生产订单"
        >
          <div className="erp-production-process__order-picker">
            <label htmlFor="production-process-order">生产订单</label>
            <RemoteReferenceSelect
              referenceType="production_orders"
              params={{ lifecycle_scope: 'all', process_only: true }}
              mapOption={productionOrderOption}
              id="production-process-order"
              aria-label="选择生产订单"
              showSearch
              allowClear
              optionFilterProp="label"
              value={selectedOrderID || undefined}
              options={options}
              placeholder="全部生产订单"
              onChange={(value) => onSelectOrder?.(value ?? null)}
            />
          </div>
          {!selectedOrderID && !loading && !error && <span>生产中 {aggregates.length} 单</span>}
        </div>
        {layout === 'current' && (
          <SelectionActionBar embedded selectedCount={active ? 1 : 0} selectedLabel={active && `${active.orderNo} · ${active.productName}`}>
            <SelectionClearAction selectedCount={active ? 1 : 0} onClear={() => select(null)} />
            <BusinessActionTooltip disabled={!active?.currentStep} disabledReason={active ? '尚未安排工序' : '请先选择产品行'}>
              <Button
                size="small"
                data-business-action-role="view"
                data-business-action-key="process-detail"
                disabled={!active?.currentStep}
                onClick={(event) => open(active, undefined, event)}
              >查看进度
              </Button>
            </BusinessActionTooltip>
            {handle && (
              <Button
                size="small"
                type="primary"
                data-business-action-key="process-handle"
                onClick={() => act(matter)}
              >
                {matter.label}
              </Button>
            )}
          </SelectionActionBar>
        )}
      </BusinessOperationPanel>
      <BusinessVisualizationFrame
        title={selectedOrderID ? '本单生产进度' : '全部在产订单进度'}
        loading={loading}
        error={error}
      >
        <VisualizationState
          loading={loading}
          error={error}
          empty={!loading && !error && filtered.length === 0}
          onRetry={onRetry}
        />
        {!loading && !error && filtered.length > 0 ? (
          <>
            {layout === 'current' && pagination.rows.length > 0 ? (
              <div className="erp-production-process__current">
                <table data-business-record-table="" data-table-lines="appearance" aria-label="当前生产事项">
                  <thead>
                    <tr>
                      <th>选择</th><th>产品与规格</th>
                      <th>生产单号</th>
                      <th>当前工序</th>
                      <th>进度</th>
                      <th className="erp-production-process__quantity">数量</th>
                      <th>当前事项与负责岗位</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagination.rows.map((item) => (
                      <tr
                        key={item.id}
                        data-product-id={item.id}
                        onClick={(event) => {
                          if (!event.target.closest('button, a, input, label') && !window.getSelection()?.toString()) select(item)
                        }}
                        data-selected={selectedItem?.id === item.id}
                      >
                        <td><Radio aria-label={`选择 ${item.orderNo} 第 ${item.lineNo} 行`} checked={active?.id === item.id} onChange={() => select(item)} /></td>
                        <td>
                          <ProcessProduct item={item} />
                        </td>
                        <td data-label="生产单号">
                          <BusinessCopyField label="生产单号" value={item.orderNo} />
                        </td>
                        <td data-label="当前工序">
                          {item.currentStep?.name || '工序待核对'}
                        </td>
                        <td data-label="进度">
                          <Tag
                            color={
                              item.current?.color || item.currentStep?.color
                            }
                          >
                            {item.current?.state ||
                              item.currentStep?.state.label ||
                              '待核对'}
                          </Tag>
                        </td>
                        <td className="erp-production-process__quantity" data-label="数量">
                          {item.current ? `${item.current.quantity} ${item.unitName}` : '—'}
                        </td>
                        <td data-label="当前事项与负责岗位">
                          <span>{processSummary(item)}</span>
                          <small>
                            {item.current
                              ? `负责岗位：${item.current.owner}`
                              : item.steps.length ? '检验与成品入库分别核对' : '负责岗位：生产安排'}
                            {item.matters.length > 1
                              ? ` · 另有 ${item.matters.length - 1} 项待跟进`
                              : ''}
                          </small>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {layout === 'matrix' ? (
              <div className="erp-production-process__lanes">
                {pagination.rows.length > 0 ? (
                  <div className="erp-production-process__head">
                    <span>产品与规格</span>
                    <div className="erp-production-process__steps">
                      {pagination.rows.find((item) => item.steps.length)?.steps.map((step) => (
                        <strong key={step.id}>{step.name}</strong>
                      ))}
                    </div>
                  </div>
                ) : null}
                {pagination.rows.map((item) => (
                  <section
                    className="erp-production-process__lane"
                    key={item.id}
                  >
                    <div className="erp-production-process__identity">
                      <BusinessCopyField label="生产单号" value={item.orderNo} />
                      <ProcessProduct
                        item={item}
                        onOpen={(event) => open(item, undefined, event)}
                      />
                    </div>
                    <div className="erp-production-process__steps">
                      {!item.steps.length && <span>尚未安排工序</span>}
                      {item.steps.map((step) => (
                        <button
                          type="button"
                          aria-label={`查看${item.productName}的${step.name}`}
                          onClick={(event) => open(item, step, event)}
                          key={step.id}
                          className={`erp-production-process__step erp-production-process__step--${step.state.key}`}
                        >
                          <strong className="erp-production-process__step-name">
                            {step.name}
                          </strong>
                          <b>{step.state.label}</b>
                          {step.batchSummary || step.state.key !== 'waiting' ? (
                            <small>
                              {step.batchSummary || '暂无在制批次'}
                              {step.executionText
                                ? ` · ${step.executionText}`
                                : ''}
                            </small>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            ) : null}
            <VisualizationPagination
              pagination={pagination}
              recordLabel="产品行"
              pageSizeOptions={VISUALIZATION_PAGE_SIZE_OPTIONS}
              onChange={(page, pageSize) => changePage({ page, pageSize })}
            />
          </>
        ) : null}
        <ProductionProcessDrawer
          item={selectedItem}
          listed={pagination.rows.includes(selectedItem)}
          step={selectedStep}
          aggregate={selectedItem?.aggregate}
          orderNo={selectedItem?.orderNo}
          open={Boolean(selectedStep) && !loading && !error}
          onClose={() => change({ stepID: null, page: pagination.page })}
          afterOpenChange={(isOpen) => {
            if (!isOpen && returnFocus.current?.isConnected) {
              returnFocus.current.focus({ preventScroll: true })
            }
          }}
          onSelectStep={(stepID) => change({ stepID })}
          available={available}
          onAction={act}
          onOpenInspection={
            onOpenInspection
              ? (inspectionID) => {
                  change({ stepID: null })
                  onOpenInspection(inspectionID)
                }
              : undefined
          }
        />
      </BusinessVisualizationFrame>
    </section>
  )
}
