import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { Alert, Button, Spin, Tag } from 'antd'
import Drawer from '@/common/components/drawer/AppDrawer.jsx'
import { progressPanel } from '../../config/sidePanelSizes.mjs'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import MobileBackToTop from '@/common/components/scroll/MobileBackToTop'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { getBusinessProgress } from '../../api/businessProgressApi.mjs'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator.js'
import ProgressRelatedTasks from './ProgressRelatedTasks.jsx'
import OrderProcessTracking from './OrderProcessTracking.jsx'
import OrderInlineProgress from './OrderInlineProgress.jsx'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import MobileDetailHeader from '../../mobile/components/MobileDetailHeader.jsx'
import MobileProgressSummary from '../../mobile/components/MobileProgressSummary.jsx'
import { BusinessCopyField } from '../business-list/BusinessCopyButton.jsx'
import { ProgressDocumentNumber } from './ProgressCompactContent.jsx'
import BusinessProgressSummary, {
  BusinessProgressHeader,
} from './BusinessProgressSummary.jsx'
import ProductIdentity from '../master-data/ProductIdentity.jsx'
import { progressProductLine, progressQuantity, progressStatusLabel } from '../../utils/businessProgress.mjs'

const ORDER_TABS = [
  { key: 'overview', label: '阶段进度' },
  { key: 'tasks', label: '当前关注' },
  { key: 'tracking', label: '流程跟踪' },
]

const SECTIONS = [
  { key: 'overview', label: '进度总览' },
  { key: 'lines', label: '产品明细' },
  { key: 'production', label: '生产单' },
  { key: 'batches', label: '工序批次' },
  { key: 'materials', label: '领料' },
  { key: 'tasks', label: '关联任务' },
]

const PRODUCTION_SECTIONS = ['production', 'batches', 'materials']
const MOBILE_TABS = [
  { key: 'overview', label: '总览' },
  { key: 'lines', label: '产品' },
  { key: 'execution', label: '生产' },
  { key: 'tasks', label: '任务' },
]

const SUPPRESS_OPEN_MOTION = Object.freeze({
  motionAppear: false,
  motionEnter: false,
})

function ProductLineRecord({ record, selected, stage }) {
  const line = progressProductLine(record)
  return (
    <article
      className="erp-progress-record erp-progress-product-record"
      data-progress-detail-line={record.id}
      data-progress-line-selected={selected || undefined}
      aria-current={selected || undefined}
    >
      <ProductIdentity productId={record.product_id} name={line.name}>
        <span className="erp-progress-product-heading">
          <strong>{line.name}</strong>
          {line.status && (stage !== 'shipment' || line.status === '已取消') && <Tag>{line.status}</Tag>}
        </span>
        <span className="erp-progress-product-quantities">
          <span>{line.quantity}</span>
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

export default function BusinessProgressDrawer({
  selection,
  sourceOrderNo,
  onClose,
  adminProfile,
  mobile = false,
  covered = false,
  suppressOpenMotion = false,
  onOpenProduction,
  onOpenTask,
  onSectionChange,
}) {
  const begin = useLatestRequestCoordinator()
  const [state, setState] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('overview')
  const recordsRef = useRef(null)
  const headingRef = useRef(null)
  const contextRef = useRef(new Map())
  const pendingTaskFocus = useRef(null)
  const pendingProductionFocus = useRef(null)
  const tabID = useId()
  const requestKey = selection ? `${selection.view}:${selection.id}` : ''
  const selectedID = selection?.id
  const selectedView = selection?.view
  const inlineOrder = !mobile && selectedView === 'orders'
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
  useEffect(() => {
    contextRef.current.clear()
  }, [adminProfile])
  useLayoutEffect(() => {
    const previous = contextRef.current.get(requestKey)
    if (inlineOrder) {
      // 换单沿用入口意图，只有返回原单时恢复此前的阅读位置。
      if (previous) previous.scrolls = selection.detailScroll || {}
      setTab(selection.section === 'tasks' || selection.section === 'tracking' ? selection.section : 'overview')
    } else {
      setTab(selection?.section || previous?.section || 'overview')
    }
  }, [inlineOrder, requestKey, selection])
  const data =
    state?.key === requestKey && state?.profile === adminProfile
      ? state.data
      : null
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
  const items = inlineOrder ? ORDER_TABS.filter((item) => item.key !== 'tracking' || canTrack) : SECTIONS.filter(
    (item) =>
      item.key === 'overview' ||
      !data ||
      (data.sections[item.key] &&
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
  const entryProductionFocus = selection?.focusProductionID
  useLayoutEffect(() => {
    pendingProductionFocus.current = entryProductionFocus
  }, [entryProductionFocus, requestKey])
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
    requestAnimationFrame(() =>
      recordsRef.current?.focus({ preventScroll: true })
    )
  }
  useLayoutEffect(() => {
    const records = recordsRef.current
    if (!data || !records) return
    const productionID = (inlineOrder && activeTab === 'overview') || activeTab === 'production' ? pendingProductionFocus.current : null
    records.scrollTop = (productionID && !inlineOrder
      ? selection?.detailScroll?.production
      : contextRef.current.get(requestKey)?.scrolls?.[activeTab] ?? selection?.detailScroll?.[activeTab]) ?? 0
    if (((inlineOrder && activeTab === 'overview') || activeTab === 'lines') && selection?.lineID && !selection?.detailScroll) {
      records.querySelector(`[data-progress-detail-line="${selection.lineID}"]`)?.scrollIntoView({ block: 'nearest' })
    }
    if (productionID) {
      const trigger = records.querySelector(`[data-progress-production-id="${productionID}"]`) || records
      trigger.focus({ preventScroll: true })
      pendingProductionFocus.current = null
    }
  }, [data, activeTab, requestKey, inlineOrder, selection?.detailScroll, selection?.lineID, selection?.section])
  const currentContext = () => {
    const saved = contextRef.current.get(requestKey)
    return {
      section: activeTab,
      // 返回时仅恢复本次进入的按钮，避免旧任务焦点覆盖生产单入口。
      focusTaskID: undefined,
      focusProductionID: undefined,
      ...(inlineOrder && { inline: saved?.inline }),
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
    tracking: canTrack ? (
      <OrderProcessTracking
        key={requestKey}
        orderID={data.row.id}
        total={data.task_total}
        mobile={mobile}
        visible={!covered && (mobile || activeTab === 'tracking')}
        scrollRef={recordsRef}
        onOpenTask={onOpenTask ? (task) => onOpenTask(task.id, currentContext()) : undefined}
        onShowTasks={mobile && data.sections.tasks ? () => showSection('tasks') : undefined}
      />
    ) : null,
  } : undefined
  const title = selectedView === 'production' ? '生产单进度' : '订单进度'
  const backLabel = sourceOrderNo ? '返回订单进度' : '返回进度看板'
  const footer = (
    <div
      className={
        mobile
          ? 'mobile-role-action-bar mobile-progress-detail-actions'
          : 'erp-progress-detail-actions'
      }
    >
      <Button onClick={onClose}>{backLabel}</Button>
    </div>
  )
  const surfaceProps = mobile
    ? {
        title: (
          <MobileDetailHeader
            title={title}
            backLabel={backLabel}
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
        ...(suppressOpenMotion
          ? {
              maskMotion: SUPPRESS_OPEN_MOTION,
              motion: SUPPRESS_OPEN_MOTION,
            }
          : {}),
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
          </>
        ),
        onClose,
        afterOpenChange: (open) => {
          if (open) focusHeading()
        },
        className: 'erp-progress-drawer erp-progress-drawer--desktop',
        width: 860,
      }
  const renderTasks = (scrollRef = recordsRef) => {
    const saved = contextRef.current.get(requestKey)
    const viewing = inlineOrder || activeTab === 'tasks'
    return (
      <div className="erp-progress-detail-records" hidden={!viewing}>
        <ProgressRelatedTasks
          key={requestKey}
          detail={data}
          mobile={mobile}
          active={viewing && !covered}
          visible={viewing}
          scrollRef={scrollRef}
          pendingFocus={pendingTaskFocus}
          saved={{
            ...(saved?.taskQuery || selection?.taskQuery),
            scrollTop: inlineOrder ? saved?.taskQuery?.scrollTop ?? selection?.taskQuery?.scrollTop : saved?.scrolls?.tasks ?? selection?.detailScroll?.tasks,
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
    return (
      <>
        {section === 'materials' && (
          <p className="erp-progress-hint">
            按已登记领料与计划用量核对。尚未领齐不代表库存缺料；采购到货需到相关业务中核对。
          </p>
        )}
        {records.length === 0 ? (
          <Empty
            description={
              section === 'production' ? '暂无关联生产单' : '暂无可见记录'
            }
          />
        ) : (
          records.map((record) => {
            const key = `${record.kind}:${record.id}`
            if (record.kind === 'sales_line' || record.kind === 'production_line') {
              return <ProductLineRecord key={key} record={record} stage={stage} selected={record.id === selection?.lineID && stage !== 'engineering'} />
            }
            const recordTitle = record.label || record.number
            return (
              <article className="erp-progress-record" key={key}>
                <div className="erp-progress-record-main">
                  <strong>{recordTitle}</strong>
                  <span>
                    {record.label && record.number ? record.number : ''}
                    {record.quantity
                      ? ` · ${progressQuantity(record.quantity)} ${record.unit}`
                      : ''}
                  </span>
                  {record.note && <p>{record.note}</p>}
                  {record.date && (
                    <span>
                      {record.kind === 'batch' ? '更新 ' : '日期 '}
                      {record.date}
                    </span>
                  )}
                </div>
                <div className="erp-progress-record-actions">
                  {record.status && (
                    <Tag
                      color={
                        ['blocked', 'REJECTED'].includes(record.status)
                          ? 'red'
                          : undefined
                      }
                    >
                      {progressStatusLabel(record.status)}
                    </Tag>
                  )}
                  {record.kind === 'production' &&
                    onOpenProduction && (
                      <Button
                        data-progress-production-id={record.id}
                        aria-label={`查看生产单进度 ${record.number || recordTitle}`}
                        onClick={() => onOpenProduction(record, { ...currentContext(), focusProductionID: record.id })}
                      >
                        查看生产单进度
                      </Button>
                    )}
                </div>
              </article>
            )
          })
        )}
        {data?.has_more?.[section] && (
          <p className="erp-progress-hint">已显示前 100 条</p>
        )}
      </>
    )
  }
  return (
    <Drawer
      sidePanel={progressPanel}
      {...surfaceProps}
      open={Boolean(selection) && !covered}
      destroyOnHidden={!covered}
      footer={footer}
    >
      {sourceOrderNo && (
        <p className="erp-progress-hint erp-progress-source-order">
          来源订单 <BusinessCopyField label="来源订单号" value={sourceOrderNo} />
        </p>
      )}
      {error && (
        <Alert
          type="error"
          showIcon
          message={error}
          action={
            <Button size="small" onClick={load} aria-label="重试">
              重试
            </Button>
          }
        />
      )}
      {data && (
        <BusinessProgressHeader
          mobile={mobile}
          row={data.row}
          access={data.access}
          showOrderConcerns={Boolean(orderFocus)}
        />
      )}
      <SlidingTabList
        className="erp-progress-detail-tabs erp-navigation-tabs"
        aria-label="进度明细分类"
      >
        {(mobile ? mobileItems : items).map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`${tabID}-${item.key}`}
            aria-controls={`${tabID}-panel`}
            aria-selected={navigationTab === item.key}
            onClick={() => changeSection(item.key)}
          >
            {item.label}
          </button>
        ))}
      </SlidingTabList>
      <section
        id={`${tabID}-panel`}
        ref={recordsRef}
        className="erp-progress-detail-scroll"
        role="tabpanel"
        aria-labelledby={`${tabID}-${navigationTab}`}
        tabIndex={0}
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
              <OrderInlineProgress
                key={`${requestKey}:${selection.section || ''}:${selection.lineID || ''}`}
                data={data}
                selection={selection}
                activeTab={activeTab}
                tracking={orderFocus?.tracking}
                renderRecords={renderRecords}
                renderTasks={renderTasks}
                remember={rememberContext}
              />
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
                <SlidingTabList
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
          {!inlineOrder && !error && data?.sections.tasks && data.access.tasks && (mobile || activeTab === 'tasks') && renderTasks()}
        </Spin>
        <MobileBackToTop enabled={mobile && Boolean(selection)} />
      </section>
    </Drawer>
  )
}
