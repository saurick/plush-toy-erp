import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { Alert, Button, Spin, Tag } from 'antd'
import { FullscreenExitOutlined, FullscreenOutlined } from '@ant-design/icons'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import { SidePanelContext } from '@/common/components/layout/SidePanelLayout.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { progressPanel } from '../../config/sidePanelSizes.mjs'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import MobileBackToTop from '@/common/components/scroll/MobileBackToTop'
import { PageTabContent, PageViewTabs } from '../PageTabHierarchy.jsx'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { getBusinessProgress } from '../../api/businessProgressApi.mjs'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator.js'
import ProgressRelatedTasks from './ProgressRelatedTasks.jsx'
import OrderProcessTracking from './OrderProcessTracking.jsx'
import OrderInlineProgress from './OrderInlineProgress.jsx'
import ProductionInlineProgress from './ProductionInlineProgress.jsx'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import MobileProgressSummary, { MobileProgressHeader } from '../../mobile/components/MobileProgressSummary.jsx'
import { ProgressDocumentNumber, ProgressDocumentStatus, ProgressMaterials } from './ProgressCompactContent.jsx'
import BusinessProgressSummary, {
  BusinessProgressHeader,
} from './BusinessProgressSummary.jsx'
import ProductIdentity from '../master-data/ProductIdentity.jsx'
import { progressProductLine } from '../../utils/businessProgress.mjs'
import { ProgressBatches, ProgressProductionOrders } from './ProgressDetailRecords.jsx'

const SECTIONS = [
  { key: 'overview', label: '业务追溯' },
  { key: 'lines', label: '产品明细' },
  { key: 'production', label: '生产单' },
  { key: 'batches', label: '工序批次' },
  { key: 'materials', label: '领料' },
  { key: 'tasks', label: '关联任务' },
]

const ORDER_SECTIONS = [
  { key: 'overview', label: '业务追溯' },
  { key: 'tasks', label: '本单任务' },
  { key: 'tracking', label: '本单流程' },
]

const PRODUCTION_INLINE_SECTIONS = [
  { key: 'overview', label: '工序与批次追溯' },
  { key: 'tasks', label: '本单任务' },
]

const PRODUCTION_SECTIONS = ['production', 'batches', 'materials']
const MOBILE_TABS = [
  { key: 'overview', label: '总览' },
  { key: 'lines', label: '产品' },
  { key: 'execution', label: '生产' },
  { key: 'tasks', label: '任务' },
]

function ProductLineRecord({ record, selected, stage, mobile }) {
  const line = progressProductLine(record)
  return (
    <article
      className="erp-progress-record erp-progress-product-record"
      data-progress-detail-line={record.id}
      data-progress-line-selected={selected || undefined}
      aria-current={selected || undefined}
    >
      <ProductIdentity productId={record.product_id} name={line.name} compact={mobile}>
        <span className="erp-progress-product-heading">
          <strong>{line.name}</strong>
          {line.status && (stage !== 'shipment' || line.status === '已取消') && <Tag>{line.status}</Tag>}
        </span>
        <span className="erp-progress-product-quantities">
          <span>{line.quantity}</span>
          {stage === 'engineering' && record.production_base != null && (
            <span>船头样 {record.sample_quantity} · 生产基数 {record.production_base} {record.unit}</span>
          )}
          {stage !== 'engineering' && line.note && <span>{line.note}</span>}
        </span>
        <span className="erp-progress-product-meta">
          {record.number && <span>第 {record.number} 行</span>}
          {line.date && <span>{line.date}</span>}
        </span>
      </ProductIdentity>
    </article>
  )
}

function useProgressDetail(selectedView, selectedID, adminProfile) {
  const requestKey = selectedID ? `${selectedView}:${selectedID}` : ''
  const begin = useLatestRequestCoordinator()
  const [state, setState] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    const request = begin('progress-detail')
    if (!selectedID || !adminProfile?.id) {
      request.finish()
      return false
    }
    setLoading(true)
    setError('')
    try {
      const data = await getBusinessProgress(
        { view: selectedView, id: selectedID },
        { signal: request.signal }
      )
      if (!request.isCurrent()) return false
      if (data.row.view !== selectedView || data.row.id !== selectedID) {
        setState(null)
        setError('进度与当前单据不一致，请重新读取。')
        return false
      }
      setState({ key: requestKey, profile: adminProfile, data })
      return true
    } catch (failure) {
      if (request.isCurrent()) {
        setState(null)
        setError(getActionErrorMessage(failure, '查看进度明细'))
      }
      return false
    } finally {
      if (request.isCurrent()) {
        setLoading(false)
        request.finish()
      }
    }
  }, [adminProfile, begin, requestKey, selectedID, selectedView])
  useEffect(() => {
    setState(null)
    load()
    return () => {
      const request = begin('progress-detail')
      request.finish()
    }
  }, [begin, load])
  const data = state?.key === requestKey && state?.profile === adminProfile ? state.data : null
  return { data, loading, error, load }
}

// 订单和生产单可能分批返回。两边都完整且每项均相同时，沿用订单里已展示的表。
function sameProgressRows(order, detail, key) {
  const rows = order?.sections[key]
  const related = detail.sections[key]
  if (!rows || order.has_more[key] || detail.has_more[key] || rows.length !== related.length) return false
  return rows.every((row, index) => {
    const other = related[index]
    return Object.keys(row).length === Object.keys(other).length &&
      Object.keys(row).every((field) => row[field] === other[field])
  })
}

function RelatedProduction({ id, order, adminProfile, initial }) {
  const { data, error, load } = useProgressDetail('production', id, adminProfile)
  const [section, setSection] = useState(initial)
  if (error) return <Alert type="error" message={error} action={<Button className="erp-icon-action" icon={recordActionIcons.reload} size="small" onClick={load} aria-label="重试生产单进度">重试</Button>} />
  if (!data) return <span role="status">正在读取生产进度…</span>
  const { row, access, sections, has_more: more } = data
  if (!access.production) return <p role="status">当前账号无法查看这张生产单。</p>
  const tabs = SECTIONS.filter(({ key }) => {
    if (key === 'overview') return true
    if (key === 'production' || key === 'tasks' || !sections[key]) return false
    if (key === 'batches') return access.wip && !(order?.access.wip && sameProgressRows(order, data, key))
    if (key === 'materials') return !sameProgressRows(order, data, key)
    return true
  })
  const active = tabs.some((item) => item.key === section) ? section : 'overview'
  return (
    <section className="erp-related-production" aria-label={`生产单进度 ${row.order_no}`}>
      {initial === 'materials' && <strong>{row.order_no} · {row.product}</strong>}
      <PageViewTabs
        horizontalScroll
        aria-label="关联生产单明细"
        value={active}
        options={tabs.map(({ key, label }) => ({ value: key, label: key === 'overview' ? '进度' : label }))}
        onChange={setSection}
      />
      {active === 'overview' && (
        <BusinessProgressSummary
          row={row}
          access={access}
          sections={Object.fromEntries(tabs.map(({ key }) => [key, sections[key]]))}
          onSelectSection={setSection}
        />
      )}
      {active === 'lines' && (
        <>
          {sections.lines.map((record) => <ProductLineRecord key={record.id} record={record} />)}
          {!sections.lines.length && <p>暂无可见产品明细</p>}
          {more.lines && <p>已显示前 100 行产品。</p>}
        </>
      )}
      {active === 'materials' && <ProgressMaterials data={data} />}
      {active === 'batches' && <ProgressBatches batches={sections.batches} hasMore={more.batches} />}
    </section>
  )
}

export default function BusinessProgressDrawer({
  selection,
  listedRow,
  sourceOrder,
  onClose,
  adminProfile,
  mobile = false,
  covered = false,
  canReadProduction = false,
  onOpenTask,
  onSectionChange,
}) {
  const sidePanelHost = React.useContext(SidePanelContext)
  const [expanded, setExpanded] = useState(null)
  const [tab, setTab] = useState('overview')
  const recordsRef = useRef(null)
  const headingRef = useRef(null)
  const contextRef = useRef(new Map())
  const pendingTaskFocus = useRef(null)
  const tabID = useId()
  const requestKey = selection ? `${selection.view}:${selection.id}` : ''
  const selectedID = selection?.id
  const selectedView = selection?.view
  const inlineOrder = selectedView === 'orders'
  const inlineProduction = selectedView === 'production' && !mobile
  const { data, loading, error, load } = useProgressDetail(selectedView, selectedID, adminProfile)
  const row = data?.row
  const split = !mobile && sidePanelHost?.sourceVisible
  // 订单与生产单可能同号段，逐款、换页或左栏快照过期时仍需独立核对。
  const inList = Boolean(split && row && listedRow && !listedRow.line && !selection.lineID &&
    ['view', 'id', 'order_no', 'updated_at', 'customer', 'due_date', 'unit', 'ordered_quantity',
      'shipped_quantity', 'remaining_quantity', 'completed_quantity', 'delivery_known', 'delivered_line_count',
    ].every((key) => listedRow[key] === row[key]))
  const inStatistics = Boolean(split && inlineOrder && row && sourceOrder && sourceOrder.number === row.order_no &&
    ['id', 'customer', 'due_date', 'unit', 'ordered_quantity', 'shipped_quantity'].every((key) => sourceOrder[key] === row[key]))
  const sameAttention = inList && ['attention_task_id', 'attention_role', 'attention_owner', 'open_tasks', 'unassigned_tasks']
    .every((key) => listedRow[key] === row[key])
  useLayoutEffect(() => {
    setExpanded(selection?.expandedProduction || null)
  }, [requestKey, adminProfile, selection?.expandedProduction])
  useEffect(() => {
    contextRef.current.clear()
  }, [adminProfile])
  useLayoutEffect(() => {
    const previous = contextRef.current.get(requestKey)
    if (inlineOrder) {
      // 换单沿用入口意图，只有返回原单时恢复此前的阅读位置。
      if (previous) {
        previous.scrolls = selection.detailScroll || {}
        previous.taskQuery = selection.taskQuery
        previous.materialPending = selection.materialPending
      }
      setTab(selection.section === 'tasks' || selection.section === 'tracking' ? selection.section : 'overview')
    } else if (inlineProduction) {
      if (previous) {
        previous.scrolls = selection.detailScroll || {}
        previous.taskQuery = selection.taskQuery
        previous.materialPending = selection.materialPending
      }
      setTab(selection?.section === 'tasks' ? 'tasks' : 'overview')
    } else {
      setTab(selection?.section || previous?.section || 'overview')
    }
  }, [inlineOrder, inlineProduction, requestKey, selection])
  const focusHeading = useCallback(() => {
    const heading = headingRef.current
    if (heading && !heading.closest('[role="dialog"]')?.contains(document.activeElement)) {
      heading.focus({ preventScroll: true })
    }
  }, [])
  useLayoutEffect(() => {
    if (data && !mobile) focusHeading()
  }, [data, focusHeading, mobile, selection])
  const sectionRecords = (section) => data?.sections?.[section] || []
  const canTrack = data?.access.tasks && hasActionPermission(adminProfile, PermissionCode.WORKFLOW_TASK_READ)
  const items = (inlineOrder ? ORDER_SECTIONS : inlineProduction ? PRODUCTION_INLINE_SECTIONS : SECTIONS).filter(
    (item) =>
      item.key === 'overview' ||
      (item.key === 'tracking' && canTrack) ||
      (data?.sections[item.key] &&
        (item.key !== 'tasks' || data.access.tasks) &&
        (item.key !== 'batches' || data.access.wip) &&
        (!['production', 'materials'].includes(item.key) ||
          data.access.production))
  )
  const activeTab = items.some((item) => item.key === tab) ? tab : 'overview'
  const productionSections = items.filter((item) =>
    PRODUCTION_SECTIONS.includes(item.key)
  )
  const mobileItems = MOBILE_TABS.filter((item) =>
    item.key === 'execution'
      ? productionSections.length > 0
      : items.some((section) => section.key === item.key)
  )
  const navigationTab =
    mobile && PRODUCTION_SECTIONS.includes(activeTab) ? 'execution' : activeTab
  // 同一组授权入口决定选中项和显示内容，按需加载的记录不决定导航。
  const navigationItems = mobile && !inlineOrder ? mobileItems : items
  const showNavigation = navigationItems.length > 1
  const panel = showNavigation
    ? { role: 'tabpanel', 'aria-labelledby': `${tabID}-${navigationTab}`, tabIndex: 0 }
    : { role: 'region', 'aria-label': navigationItems[0]?.label, tabIndex: -1 }
  const rememberContext = useCallback((changes) => {
    if (!requestKey) return
    contextRef.current.set(requestKey, {
      ...contextRef.current.get(requestKey),
      ...changes,
    })
    if (contextRef.current.size > 20) {
      contextRef.current.delete(contextRef.current.keys().next().value)
    }
  }, [requestKey])
  const entryTaskQuery = selection?.taskQuery
  const entryTaskScroll = selection?.detailScroll?.tasks
  const entryTaskFocus = selection?.focusTaskID
  useLayoutEffect(() => {
    pendingTaskFocus.current = entryTaskFocus
    if (!entryTaskQuery) return
    rememberContext({
      taskQuery: entryTaskQuery,
      scrolls: { ...contextRef.current.get(requestKey)?.scrolls, tasks: entryTaskScroll ?? 0 },
    })
  }, [entryTaskFocus, entryTaskQuery, entryTaskScroll, rememberContext, requestKey])
  const changeSection = (section) => {
    const next =
      section === 'execution'
        ? PRODUCTION_SECTIONS.includes(activeTab)
          ? activeTab
          : productionSections[0]?.key
        : section
    if (!next) return
    rememberContext({ section: next })
    setTab(next)
    onSectionChange?.(next)
  }
  const showSection = (section) => {
    changeSection(section)
    requestAnimationFrame(() => recordsRef.current?.focus({ preventScroll: true }))
  }
  useLayoutEffect(() => {
    const records = recordsRef.current
    if (!data || !records) return
    records.scrollTop = contextRef.current.get(requestKey)?.scrolls?.[activeTab] ?? selection?.detailScroll?.[activeTab] ?? 0
    if (!selection?.detailScroll) {
      // 资料和出货引用同一条产品行，逐款入口只定位标记的出货行。
      if (selection?.lineID && ((inlineOrder && activeTab === 'overview') || activeTab === 'lines')) {
        records.querySelector('[data-progress-line-selected]')?.scrollIntoView({ block: 'nearest' })
      } else if (inlineProduction && activeTab === 'overview' && selection?.section === 'lines') {
        records.querySelector('[data-progress-stage="lines"]')?.scrollIntoView({ block: 'start' })
      } else if (inlineOrder && activeTab === 'overview' && selection?.section === 'lines') {
        records.querySelector('[data-progress-stage="shipment"]')?.scrollIntoView({ block: 'start' })
      }
    }
  }, [data, activeTab, requestKey, inlineOrder, inlineProduction, selection?.detailScroll, selection?.lineID, selection?.section])
  const currentContext = () => {
    const saved = contextRef.current.get(requestKey)
    return {
      section: activeTab,
      focusTaskID: undefined,
      expandedProduction: expanded,
      materialPending: saved?.materialPending ?? selection?.materialPending,
      taskQuery: saved?.taskQuery || selection?.taskQuery,
      detailScroll: {
        ...selection?.detailScroll,
        ...saved?.scrolls,
        [activeTab]: recordsRef.current?.scrollTop || 0,
      },
    }
  }
  const orderFocus = data?.row.view === 'orders' ? {
    mobile,
    tracking: canTrack && activeTab === 'tracking' ? (
      <OrderProcessTracking
        key={requestKey}
        orderID={data.row.id}
        mobile={mobile}
        visible={!covered && activeTab === 'tracking'}
        scrollRef={recordsRef}
        trackingKey={selection.trackingKey}
        trackingCount={selection.trackingCount}
        trackingScroll={selection.detailScroll?.tracking}
        onOpenTask={onOpenTask ? (task, trackingKey, trackingCount) =>
          onOpenTask(task.id, { ...currentContext(), trackingKey, trackingCount }) : undefined}
      />
    ) : null,
  } : undefined
  const title = selectedView === 'production' ? '生产单进度' : '订单进度'
  const surfaceProps = mobile
    ? {
        title: (
          <MobileProgressHeader
            key={requestKey}
            row={covered ? null : row}
            fallback={selection?.orderNo || title}
            onBack={onClose}
          />
        ),
        width: '100%',
        onClose,
        closable: false,
        afterOpenChange: (open) => {
          if (!open || !entryTaskFocus) return
          const trigger = recordsRef.current?.querySelector(`[data-progress-task-id="${entryTaskFocus}"]`)
          trigger?.focus({ preventScroll: true })
        },
        className: 'erp-progress-drawer erp-progress-drawer--mobile',
        classNames: { body: 'mobile-detail-content' },
      }
    : {
        title: (
          <>
            <ProgressDocumentNumber number={data?.row.order_no} view={selectedView}>
              <span role="heading" aria-level={2} ref={headingRef} tabIndex={-1}>
                {data?.row.order_no?.trim() || selection?.orderNo || '订单'}
              </span>
            </ProgressDocumentNumber>{' '}
            · {title}
            {inList && <> <ProgressDocumentStatus status={data.row.status} /></>}
          </>
        ),
        onClose,
        afterOpenChange: (open) => {
          if (open) focusHeading()
        },
        extra: sidePanelHost && (
          <Button
            type="text"
            size="small"
            data-testid="business-progress-panel-maximize-toggle"
            icon={sidePanelHost.maximized ? <FullscreenExitOutlined aria-hidden="true" /> : <FullscreenOutlined aria-hidden="true" />}
            aria-pressed={sidePanelHost.maximized}
            onClick={sidePanelHost.toggleMaximized}
          >
            {sidePanelHost.maximized ? '恢复分栏' : '展开宽屏'}
          </Button>
        ),
        closable: { 'aria-label': `关闭${title}` },
        className: 'erp-progress-drawer erp-progress-drawer--desktop',
        width: 860,
      }
  const renderTasks = () => {
    const saved = contextRef.current.get(requestKey)
    const viewing = activeTab === 'tasks'
    return (
      <div className="erp-progress-detail-records" hidden={!viewing}>
        <ProgressRelatedTasks
          key={requestKey}
          detail={data}
          mobile={mobile}
          active={viewing && !covered}
          visible={viewing}
          scrollRef={recordsRef}
          pendingFocus={pendingTaskFocus}
          saved={{
            ...(saved?.taskQuery || selection?.taskQuery),
            scrollTop: saved?.scrolls?.tasks ?? selection?.detailScroll?.tasks ?? saved?.taskQuery?.scrollTop ?? selection?.taskQuery?.scrollTop,
          }}
          onRemember={(taskQuery) => rememberContext({ taskQuery })}
          onOpen={onOpenTask ? (record, taskQuery) => {
            onOpenTask(record.id, { ...currentContext(), taskQuery, focusTaskID: record.id })
          } : undefined}
        />
      </div>
    )
  }
  const renderRecords = (section, stage) => {
    const records = sectionRecords(section)
    const hasMore = data.has_more[section]
    // 生产单和用料各自分页。只依据当前响应中的单号标识查询，不能用物料名猜测所属单据。
    const canExpand = selectedView === 'orders' && canReadProduction && data.access.production &&
      (section === 'production' || (section === 'materials' && inlineOrder))
    const production = canExpand ? {
      expandedID: expanded?.section === section ? expanded.rowID : null,
      onOpen: (record) => {
        setExpanded((prev) => prev?.section === section && prev.rowID === record.id ? null : { section, rowID: record.id })
      },
      renderDetail: (record) => {
        const id = section === 'production' ? record.id : record.parent_id
        return (
          <RelatedProduction
            key={id}
            id={id}
            order={inlineOrder ? data : null}
            initial={section === 'materials' ? 'materials' : 'overview'}
            adminProfile={adminProfile}
          />
        )
      },
    } : {}
    if (section === 'materials') {
      return (
        <ProgressMaterials
          key={requestKey}
          data={data}
          inline={inlineOrder}
          savedPending={contextRef.current.get(requestKey)?.materialPending ?? selection?.materialPending ?? false}
          onFilter={(materialPending) => {
            if (expanded?.section === 'materials') setExpanded(null)
            rememberContext({ materialPending })
          }}
          {...production}
        />
      )
    }
    if (section === 'batches') return <ProgressBatches batches={records} hasMore={hasMore} />
    if (section === 'production') {
      return (
        <ProgressProductionOrders
          records={records}
          hasMore={hasMore}
          {...production}
        />
      )
    }
    return (
      <>
        {records.length === 0 && <Empty description="暂无可见记录" />}
        {records.map((record) => (
          <ProductLineRecord
            key={record.id}
            record={record}
            stage={stage}
            mobile={mobile}
            selected={record.id === selection?.lineID && stage !== 'engineering'}
          />
        ))}
        {hasMore && <p className="erp-progress-hint">已显示前 100 条</p>}
      </>
    )
  }
  return (
    <AppPanel
      sidePanel={progressPanel}
      {...surfaceProps}
      open={Boolean(selection) && !covered}
      destroyOnHidden={!covered}
    >
      {error && (
        <Alert
          type="error"
          showIcon
          message={error}
          action={
            <Button className="erp-icon-action" icon={recordActionIcons.reload} size="small" onClick={load} aria-label="重试">
              重试
            </Button>
          }
        />
      )}
      {data && !mobile && !inList && (
        <BusinessProgressHeader row={row} inStatistics={inStatistics} />
      )}
      {showNavigation && (
        <PageViewTabs
          className="erp-progress-detail-tabs"
          aria-label="进度明细分类"
          value={navigationTab}
          options={navigationItems.map(({ key, label }) => ({
            value: key,
            label,
            tabId: `${tabID}-${key}`,
            panelId: `${tabID}-panel`,
          }))}
          onChange={changeSection}
        />
      )}
      <PageTabContent active={showNavigation}>
        <section
          id={`${tabID}-panel`}
          ref={recordsRef}
          className="erp-progress-detail-scroll"
          {...panel}
          onScroll={(event) =>
            rememberContext({
              scrolls: {
                ...contextRef.current.get(requestKey)?.scrolls,
                [activeTab]: event.currentTarget.scrollTop,
              },
            })
          }
        >
          <Spin spinning={loading}>
            {!error &&
              data &&
              (inlineOrder ? (
                activeTab === 'tracking' ? (
                  <div className="erp-progress-overview erp-order-inline">{orderFocus?.tracking}</div>
                ) : activeTab === 'tasks' ? renderTasks() : (
                  <OrderInlineProgress
                    attentionInList={sameAttention}
                    mobile={mobile}
                    adminProfile={adminProfile}
                    key={requestKey}
                    data={data}
                    renderRecords={renderRecords}
                    initialSection={selection?.section}
                    selectedLineID={selection?.lineID}
                  />
                )
              ) : inlineProduction ? (
                activeTab === 'tasks' ? renderTasks() : (
                  <ProductionInlineProgress
                    attentionInList={sameAttention}
                    key={requestKey}
                    data={data}
                    renderRecords={renderRecords}
                  />
                )
              ) : activeTab === 'overview' ? (
                mobile ? (
                  <MobileProgressSummary
                    data={data}
                    onSelectSection={showSection}
                    orderFocus={orderFocus}
                  />
                ) : (
                  <BusinessProgressSummary
                    row={data.row}
                    access={data.access}
                    sections={data.sections}
                    onSelectSection={showSection}
                    orderFocus={orderFocus}
                  />
                )
              ) : mobile && navigationTab === 'execution' ? (
                <section className="mobile-progress-execution" aria-label="生产执行记录">
                  <PageViewTabs
                    aria-label="生产执行记录分类"
                    options={productionSections.map(({ key, label }) => ({
                      value: key,
                      label: `${label} ${sectionRecords(key).length}${data.has_more?.[key] ? '+' : ''}`,
                      tabId: `${tabID}-execution-${key}`,
                      panelId: `${tabID}-execution-panel`,
                    }))}
                    value={activeTab}
                    onChange={changeSection}
                  />
                  <div id={`${tabID}-execution-panel`} role="tabpanel" aria-labelledby={`${tabID}-execution-${activeTab}`}>
                    {renderRecords(activeTab)}
                  </div>
                </section>
              ) : activeTab !== 'tasks' ? (
                <div className="erp-progress-detail-records">
                  {renderRecords(activeTab)}
                </div>
              ) : null)}
            {!inlineOrder && !inlineProduction && !error && data?.sections.tasks && data.access.tasks && (mobile || activeTab === 'tasks') && renderTasks()}
          </Spin>
          <MobileBackToTop enabled={mobile && Boolean(selection)} />
        </section>
      </PageTabContent>
    </AppPanel>
  )
}
