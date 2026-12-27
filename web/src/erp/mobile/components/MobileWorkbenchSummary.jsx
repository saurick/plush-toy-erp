import React, { useEffect, useState } from 'react'
import { Button } from 'antd'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import ProductAttachmentThumbnail from '../../components/media/ProductAttachmentThumbnail.jsx'
import SearchInput from '@/common/components/SearchInput'
import MobileListContinuation from '@/common/components/navigation/MobileListContinuation.jsx'
import useAppendPages from '@/common/hooks/useAppendPages.js'
import {
  FinancePaymentDirection,
  FinancePaymentStatus,
} from '../../../common/consts/statuses.generated.mjs'
import { listFinancePayments } from '../../api/operationalFactApi.mjs'
import {
  getEngineeringMaterialRequest,
  listEngineeringMaterialRequests,
  listSalesOrderSummary,
} from '../../api/masterDataOrderApi.mjs'
import {
  postedPaymentRows,
  readPaymentSummaryPeriod,
  readSalesSummaryFilters,
  SALES_SUMMARY_STATUSES,
} from '../../utils/workbenchSummary.mjs'
import {
  engineeringMaterialStatusLabel,
  getEngineeringMaterialTaskContext,
} from '../../utils/engineeringMaterialTask.mjs'
import { formatNumeric20Scale6Summary } from '../../utils/numeric20Scale6.mjs'
import MaterialCheck from '../../components/sales-orders/MaterialCheck.jsx'

const size = 20

async function readSummary(kind, keyword, offset, signal) {
  if (kind === 'payments') {
    const { dateFrom, dateTo } = readPaymentSummaryPeriod(new URLSearchParams())
    const data = await listFinancePayments(
      {
        status: FinancePaymentStatus.POSTED,
        include_totals: true,
        limit: 1,
        date_from: dateFrom,
        date_to: dateTo,
      },
      { signal }
    )
    const items = postedPaymentRows(data)
    return {
      items,
      total: items.length,
      range: `${dateFrom} 至 ${dateTo} 已入账`,
    }
  }
  const materials = kind === 'materials'
  const data = materials
    ? await listEngineeringMaterialRequests({ keyword, status: '', page: offset / size + 1, limit: size }, { signal })
    : await listSalesOrderSummary({
      ...readSalesSummaryFilters(new URLSearchParams({ 'sales.q': keyword })),
      limit: size,
      offset,
    }, { signal })
  const next = offset + (materials ? size : data.items.length)
  return { ...data, nextCursor: next < data.total ? next : null }
}

function MaterialPreview({ record, task, onOpen, active }) {
  const [result, setResult] = useState(null)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!active || result) return undefined
    const controller = new AbortController()
    getEngineeringMaterialRequest(
      { sales_order_id: record.sales_order_id, request_id: record.id },
      { signal: controller.signal }
    )
      .then((request) => {
        if (controller.signal.aborted) return
        if (
          request.id !== record.id ||
          request.sales_order_id !== record.sales_order_id
        ) {
          throw new Error('用料申请不匹配')
        }
        setResult({ request })
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ error: true })
      })
    return () => controller.abort()
  }, [record.id, record.sales_order_id, active, result, attempt])
  if (!result) return <p role="status">正在读取用料…</p>
  if (result.error) {
    return (
      <p role="alert">
        无法读取用料
        <Button
          onClick={() => {
            setResult(null)
            retry(attempt + 1)
          }}
        >
          重试
        </Button>
      </p>
    )
  }
  return (
    <MaterialCheck
      request={result.request}
      tools={
        task && (
          <Button
            type="link"
            data-mobile-workbench-task-return-id={task.id}
            onClick={() => onOpen(task.id)}
          >
            查看当前任务
          </Button>
        )
      }
    />
  )
}

function SummaryRows({ kind, data, tasks, onOpen, canViewProduct, active }) {
  const [selected, select] = useState(null)
  if (!data.items.length) return <p>暂无符合条件的记录</p>
  if (kind === 'payments') {
    return (
      <>
        {data.items.map((row) => (
          <div key={row.currency} className="mobile-task-workbench__card">
            {[FinancePaymentDirection.RECEIPT, FinancePaymentDirection.DISBURSEMENT].map((direction) => (
              <div key={direction} className="mobile-task-workbench__row">
                <span>{direction === FinancePaymentDirection.RECEIPT ? '已收款' : '已付款'} · {row[direction]?.count || 0} 笔</span>
                <span>{row.currency} {formatNumeric20Scale6Summary(row[direction]?.amount ?? '0', 2)}</span>
              </div>
            ))}
            <div className="mobile-task-workbench__row">
              <strong>收付净额</strong>
              <strong>{row.currency} {row.net}</strong>
            </div>
          </div>
        ))}
      </>
    )
  }
  if (kind === 'materials') {
    return data.items.map((row) => {
      const current = (data.items.some((item) => item.id === selected) ? selected : data.items[0].id) === row.id
      const task = tasks.find((item) => {
        const match = getEngineeringMaterialTaskContext(item)
        return (
          match?.requestID === row.id && match.orderID === row.sales_order_id
        )
      })
      return (
        <div className="mobile-task-workbench__card" key={row.id}>
          <button
            type="button"
            className="mobile-task-workbench__row"
            aria-pressed={current}
            onClick={() => select(row.id)}
          >
            <span>
              <strong>{row.products.join('、') || '未填写产品名称'}</strong>
              <small>{row.order_no}</small>
            </span>
            <span>
              {engineeringMaterialStatusLabel(row.status)} ·{' '}
              {current ? '核对中' : '核对'}
            </span>
          </button>
          {current && (
            <MaterialPreview
              key={row.id}
              record={row}
              task={task}
              onOpen={onOpen}
              active={active}
            />
          )}
        </div>
      )
    })
  }
  return data.items.map((row) => (
    <div
      className="mobile-task-workbench__row mobile-task-workbench__card"
      key={row.id}
    >
      {canViewProduct &&
        row.product_id > 0 &&
        row.product_image_attachment_id > 0 && (
          <ProductAttachmentThumbnail
            item={{
              kind: 'product',
              productID: row.product_id,
              imageAttachmentID: row.product_image_attachment_id,
              name: row.requested_product_name || row.product_name_snapshot,
              code: row.customer_product_no,
            }}
          />
        )}
      <span>
        <strong>
          {row.requested_product_name ||
            row.product_name_snapshot ||
            '未填写产品名称'}
        </strong>
        <small>
          {row.order_no} · {row.customer_name}
        </small>
      </span>
      <span>
        {formatNumeric20Scale6Summary(row.ordered_quantity)} {row.unit_name}
        <small>
          {SALES_SUMMARY_STATUSES.find((s) => s.value === row.lifecycle_status)
            ?.label || '待核对'}
        </small>
      </span>
    </div>
  ))
}

export default function MobileWorkbenchSummary({
  profile,
  option,
  visible,
  coveredByDetail,
  tasks,
  onOpen,
  refreshKey,
  scrollRef,
}) {
  const kind = option.value
  const active = visible && !coveredByDetail
  const [keyword, setKeyword] = useState('')
  const key = JSON.stringify([kind, keyword])
  const { page, loading, appending, error, appendError, loadMore, reload } = useAppendPages({
    active,
    queryKey: key,
    refreshKey,
    getItemKey: kind === 'payments' ? (row) => row.currency : undefined,
    errorLabel: '读取工作概览汇总',
    loadPage: ({ cursor = 0, signal }) => readSummary(kind, keyword, cursor, signal),
  })

  return (
    <section
      className="mobile-task-workbench mobile-task-workbench__summary"
      hidden={!visible}
      id={option.panelId}
      role="tabpanel"
      aria-labelledby={option.tabId}
    >
      <div className="mobile-task-workbench__query">
        {kind === 'payments' ? (
          page && <p>{page.range}</p>
        ) : (
          <SearchInput
            size="large"
            submitOnClear
            value={keyword}
            key={kind}
            aria-label="搜索汇总"
            placeholder="搜单号、产品"
            maxLength={100}
            allowClear
            onSearch={(next) => {
              if (keyword === next.trim()) return
              setKeyword(next.trim())
              scrollRef.current?.scrollTo({ top: 0 })
            }}
          />
        )}
      </div>
      {loading && !page && (
        <p role="status">正在读取汇总…</p>
      )}
      {error && (
        <p role="alert">
          {error}
          <Button onClick={reload}>重试</Button>
        </p>
      )}
      {page && (
        <SummaryRows
          canViewProduct={hasActionPermission(
            profile,
            PermissionCode.PRODUCT_READ
          )}
          key={key}
          kind={kind}
          data={page}
          tasks={tasks}
          onOpen={onOpen}
          active={active}
        />
      )}
      {kind !== 'payments' && page && (
        <MobileListContinuation
          scrollRef={scrollRef}
          active={active && !error}
          waiting={loading}
          hasMore={page.nextCursor != null}
          loading={appending}
          error={appendError}
          loaded={page.items.length}
          total={page.total}
          unit="项"
          batchSize={size}
          onMore={loadMore}
        />
      )}
    </section>
  )
}
