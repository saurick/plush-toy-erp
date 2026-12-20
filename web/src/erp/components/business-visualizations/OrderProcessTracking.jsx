import React, { useEffect, useState } from 'react'
import { Button } from 'antd'
import { DownOutlined, ForkOutlined, UpOutlined } from '@ant-design/icons'
import { listWorkflowTracking } from '../../api/workflowApi.mjs'
import { trackingStatus, trackingTitle } from '../../utils/workflowTracking.mjs'
import { WorkflowTrackingDetailPane } from '../workflow/WorkflowTrackingDrawer.jsx'
import Select from '@/common/components/select/AppSelect'
import MobileListContinuation from '@/common/components/navigation/MobileListContinuation.jsx'
import useAppendPages from '@/common/hooks/useAppendPages.js'

const pageSize = 20

async function readOrderProcesses(orderID, offset, signal) {
  const page = await listWorkflowTracking({
    scope: 'visible',
    record_type: 'flow',
    source_type: 'sales_order',
    source_id: orderID,
    limit: pageSize,
    offset,
  }, { signal })
  // 只接受本订单的正式流程。
  if (page.items.some((item) => item.source_type !== 'sales_order' || item.source_id !== orderID || item.kind !== 'process')) {
    throw new Error('流程归属与订单不一致')
  }
  return page
}

function OrderProcesses({ orderID, onOpenTask, mobile, visible, scrollRef }) {
  const [offset, setOffset] = useState(0)
  const [selected, select] = useState(null)
  const [attempt, retry] = useState(0)
  const [response, setResponse] = useState(null)
  const key = JSON.stringify([orderID, offset, attempt])
  const mobileList = useAppendPages({
    active: mobile && visible,
    queryKey: String(orderID),
    errorLabel: '读取本单流程',
    loadPage: async ({ cursor = 0, signal }) => {
      const page = await readOrderProcesses(orderID, cursor, signal)
      const next = cursor + page.items.length
      return { ...page, nextCursor: next < page.total ? next : null }
    },
  })
  useEffect(() => {
    if (mobile || !visible) return undefined
    const controller = new AbortController()
    readOrderProcesses(orderID, offset, controller.signal)
      .then((page) => {
        if (!controller.signal.aborted) setResponse({ key, page })
      })
      .catch(() => {
        if (!controller.signal.aborted) setResponse({ key, failed: true })
      })
    return () => controller.abort()
  }, [orderID, offset, key, mobile, visible])
  const current = response?.key === key ? response : null
  const page = mobile ? mobileList.page : current?.page
  const failed = mobile ? mobileList.error : current?.failed
  if (failed)
    { return (
      <p role="alert">
        暂时无法读取本单流程。
        <Button size="small" onClick={mobile ? mobileList.reload : () => retry(attempt + 1)}>
          重新读取
        </Button>
      </p>
    ) }
  if (!page) return <p role="status">正在读取本单流程…</p>
  const { items, total } = page
  if (!total)
    { return <p>本单暂无可见的正式流程。请按业务进度和相关记录核对。</p> }
  const active = items.find((item) => item.id === selected) || items[0]
  const mobileMore = mobile && mobileList.page?.nextCursor != null
  const changePage = (delta) => {
    select(null)
    setOffset(Math.max(0, offset + delta))
  }
  return (
    <>
      <div className="erp-order-process__choice">
        {items.length > 1 || mobileMore ? (
          <Select
            label="本单流程"
            aria-label="本单流程"
            value={active?.id}
            onChange={select}
            options={items.map((item) => ({
              value: item.id,
              label: `${trackingTitle(item)} · ${trackingStatus(item)} · ${item.initiator_name || '发起人未记录'}`,
            }))}
          />
        ) : (
          active && (
            <strong>
              {trackingTitle(active)} · {trackingStatus(active)}
            </strong>
          )
        )}
        {!mobile && offset > 0 && (
          <Button size="small" onClick={() => changePage(-pageSize)}>
            上一页
          </Button>
        )}
        {!mobile && offset + items.length < total && (
          <Button size="small" onClick={() => changePage(pageSize)}>
            下一页
          </Button>
        )}
      </div>
      {mobileMore && (
        <MobileListContinuation
          scrollRef={scrollRef}
          active={visible}
          waiting={mobileList.loading}
          loading={mobileList.appending}
          error={mobileList.appendError}
          hasMore
          loaded={items.length}
          total={total}
          batchSize={pageSize}
          unit="条流程"
          showCount={false}
          onMore={mobileList.loadMore}
        />
      )}
      {active && (
        <WorkflowTrackingDetailPane
          key={active.id}
          trackingRef={{ kind: active.kind, id: active.id }}
          expectedOrderID={orderID}
          embedded
          taskInline
          mobile={mobile}
          mobileScrollRef={scrollRef}
          suspended={!visible}
          showActions={mobile}
          onOpenTask={mobile ? onOpenTask : undefined}
        />
      )}
    </>
  )
}

export default function OrderProcessTracking({
  orderID,
  onOpenTask,
  onShowTasks,
  total,
  mobile = false,
  visible = true,
  scrollRef,
}) {
  const [open, setOpen] = useState(false)
  // 电脑端切入时重读当前订单，保留所选流程和已展开的历史记录。
  useEffect(() => {
    if (!mobile && visible) setOpen(true)
  }, [mobile, visible])
  return (
    <section className="erp-order-process" aria-label="本单流程跟踪" hidden={!mobile && !visible}>
      {mobile && (
        <div className="erp-order-process__heading">
          <h3>
            <ForkOutlined aria-hidden="true" /> 流程跟踪
          </h3>
          <Button
            type="link"
            size="small"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? (
              <>
                收起流程
                <UpOutlined />
              </>
            ) : (
              <>
                查看流程详情
                <DownOutlined />
              </>
            )}
          </Button>
        </div>
      )}
      {open && (
        <>
          <OrderProcesses orderID={orderID} onOpenTask={onOpenTask} mobile={mobile} visible={visible} scrollRef={scrollRef} />
          {onShowTasks && (
            <button
              type="button"
              className="erp-order-process__related"
              onClick={onShowTasks}
            >
              <strong>
                相关工作{Number.isSafeInteger(total) ? ` · ${total} 项` : ''}
              </strong>
              <span>查看任务和记录 ›</span>
            </button>
          )}
        </>
      )}
    </section>
  )
}
