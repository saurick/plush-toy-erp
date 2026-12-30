import React, { useEffect, useState } from 'react'
import { Button } from 'antd'
import { DownOutlined, UpOutlined } from '@ant-design/icons'
import { recordActionIcons } from '../../components/business-list/recordActionIcons.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import AppEmpty from '@/common/components/empty/AppEmpty.jsx'
import BusinessCard from '@/common/components/layout/BusinessCard.jsx'
import BusinessAttachmentModalButton from '../../components/business-list/BusinessAttachmentModalButton.jsx'
import { paymentSourceReference } from '../../components/finance/financePaymentPresentation.jsx'
import { unixSecondsToBusinessDate } from '../../utils/businessDate.mjs'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { hasActionPermission, unixToDateInputValue } from '../../utils/masterDataOrderView.mjs'
import ProductAttachmentThumbnail from '../../components/media/ProductAttachmentThumbnail.jsx'
import SearchMatch, { matchesSearchText } from '@/common/components/SearchMatch'
import MobileListSearch from '@/common/components/navigation/MobileListSearch'
import { BUSINESS_SEARCH_SCOPES } from '../../utils/businessSearchScopes.mjs'
import MobileListContinuation from '@/common/components/navigation/MobileListContinuation.jsx'
import useAppendPages from '@/common/hooks/useAppendPages.js'
import { FinancePaymentDirection } from '../../../common/consts/statuses.generated.mjs'
import { listFinancePayments } from '../../api/operationalFactApi.mjs'
import {
  getEngineeringMaterialRequest,
  listEngineeringMaterialRequests,
  listSalesOrderSummary,
} from '../../api/masterDataOrderApi.mjs'
import {
  PAYMENT_SUMMARY_PERIOD_PRESETS,
  postedPaymentQuery,
  postedPaymentDetails,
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

async function readSummary(kind, keyword, offset, signal, range) {
  if (kind === 'payments') {
    const data = await listFinancePayments(postedPaymentQuery(range), { signal })
    const items = postedPaymentRows(data)
    return { items, total: items.length }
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
          className="erp-icon-action"
          icon={recordActionIcons.reload}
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
      embedded
      request={result.request}
      tools={
        task && (
          <Button
            className="erp-icon-action"
            icon={recordActionIcons.openSource}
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

function CheckFields({ fields }) {
  return (
    <dl className="mobile-task-workbench__fields">
      {fields.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value == null || value === '' ? '—' : value}</dd>
        </div>
      ))}
    </dl>
  )
}

function quantity(value, unit) {
  return value == null || value === '' ? '—' : [formatNumeric20Scale6Summary(value), unit].filter(Boolean).join(' ')
}

function SalesCheck({ row, profile }) {
  const commercial = hasActionPermission(profile, PermissionCode.FIELD_SALES_COMMERCIAL_READ)
  const fields = [
    ['客户款号', row.customer_product_no && <SearchMatch>{row.customer_product_no}</SearchMatch>],
    ['客户订单号', row.customer_order_no && <SearchMatch>{row.customer_order_no}</SearchMatch>],
    ['下单日期', unixToDateInputValue(row.order_date)],
    ['计划交期', unixToDateInputValue(row.planned_delivery_date)],
    ['订单数量', quantity(row.ordered_quantity, row.unit_name)],
    ['船头样', quantity(row.pre_shipment_sample_quantity, row.unit_name)],
    ['生产数量', quantity(row.production_quantity, row.unit_name)],
    ['未出货数量', quantity(row.unshipped_quantity, row.unit_name)],
    ...(commercial ? [['单价', row.unit_price]] : []),
    ...(commercial && hasActionPermission(profile, PermissionCode.FIELD_FINANCE_SETTLEMENT_READ) ? [['币种', row.currency]] : []),
    ['跟单业务员', row.sales_owner],
    ['设计师', row.designer],
    ['订单分类', row.order_category === 'REPEAT' ? '返单' : row.order_category === 'NEW' ? '新单' : '—'],
    ['工艺要求', row.process_requirement],
    ['备注', row.note],
  ]
  return (
    <div className="mobile-task-workbench__detail">
      <CheckFields fields={fields} />
      {row.sales_order_id > 0 && hasActionPermission(profile, PermissionCode.SALES_ORDER_READ) && (
        <BusinessAttachmentModalButton
          ownerType="sales_order"
          ownerId={row.sales_order_id}
          buttonText="查看订单附件"
          modalTitle={`${row.order_no} · 订单附件`}
          canUpload={false}
          canWithdraw={false}
        />
      )}
    </div>
  )
}

function PaymentDetails({ range, group, active, refreshKey }) {
  const { page, loading, error, reload, appending, appendError, loadMore } = useAppendPages({
    active,
    refreshKey,
    queryKey: JSON.stringify([range, group.currency, group.direction]),
    errorLabel: '读取收付款明细',
    loadPage: async ({ cursor = 0, signal }) => {
      const data = await listFinancePayments(postedPaymentQuery(range, group, cursor, size), { signal })
      const { payments, total } = postedPaymentDetails(data, group)
      const next = cursor + payments.length
      return { items: payments, total, nextCursor: next < total ? next : null }
    },
  })
  return (
    <div className="mobile-task-workbench__detail" aria-busy={loading}>
      {loading && <AppEmpty variant="inline" state="loading" description="正在读取收付款明细…" />}
      {error && (
        <AppEmpty variant="inline" state="error" description={error}>
          <Button className="erp-icon-action" icon={recordActionIcons.reload} onClick={reload}>重试</Button>
        </AppEmpty>
      )}
      {page && !error && !loading && (
        <>
          {!page.items.length && <AppEmpty variant="inline" description="没有符合条件的已入账记录" />}
          {page.items.map((item) => (
            <CheckFields
              key={item.id}
              fields={[
                ['收付款单号', item.payment_no],
                ['实际收付日期', unixSecondsToBusinessDate(item.occurred_at)],
                ['金额', `${item.currency} ${formatNumeric20Scale6Summary(item.amount, 2)}`],
                ['账户摘要', item.account_ref],
                ['业务凭据', item.evidence_ref],
                ['关联来源', paymentSourceReference(item)],
              ]}
            />
          ))}
          <MobileListContinuation
            active={active}
            hasMore={page.nextCursor != null}
            loading={appending}
            error={appendError}
            loaded={page.items.length}
            total={page.total}
            unit="笔"
            batchSize={size}
            onMore={loadMore}
          />
        </>
      )}
    </div>
  )
}

function summaryEmptyDescription(kind, range) {
  if (kind === 'payments') return range.dateFrom ? '所选期间没有已入账的收付款' : '没有已入账的收付款'
  return kind === 'materials' ? '暂无用料申请' : '暂无销售订单明细'
}

function SummaryRows({ kind, data, tasks, onOpen, profile, active, range, refreshKey, keyword }) {
  // 材料首次进入时自动核对第一项，主动收起后保留空选择。
  const [selected, select] = useState(undefined)
  if (kind === 'payments') {
    return data.items.map((row) => (
      <BusinessCard mobile key={row.currency} className="mobile-task-workbench__card">
        {[FinancePaymentDirection.RECEIPT, FinancePaymentDirection.DISBURSEMENT].map((direction) => {
          const id = `${row.currency}:${direction}`
          const current = selected === id
          return (
            <React.Fragment key={direction}>
              <button
                type="button"
                className="mobile-task-workbench__row"
                aria-expanded={current}
                onClick={() => select(current ? null : id)}
              >
                <span>{direction === FinancePaymentDirection.RECEIPT ? '已入账收款' : '已入账付款'} · {row[direction]?.count || 0} 笔</span>
                <span>{row.currency} {formatNumeric20Scale6Summary(row[direction]?.amount ?? '0', 2)}</span>
                {current ? <UpOutlined aria-hidden /> : <DownOutlined aria-hidden />}
              </button>
              {current && <PaymentDetails range={range} group={{ currency: row.currency, direction }} active={active} refreshKey={refreshKey} />}
            </React.Fragment>
          )
        })}
        <div className="mobile-task-workbench__row">
          <strong>收付净额</strong>
          <strong>{row.currency} {row.net}</strong>
        </div>
      </BusinessCard>
    ))
  }
  if (kind === 'materials') {
    return data.items.map((row) => {
      const current = (selected === undefined ? data.items[0].id : selected) === row.id
      const task = tasks.find((item) => {
        const match = getEngineeringMaterialTaskContext(item)
        return (
          match?.requestID === row.id && match.orderID === row.sales_order_id
        )
      })
      return (
        <BusinessCard mobile className="mobile-task-workbench__card" key={row.id}>
          <BusinessCard.Row
            className="mobile-task-workbench__row"
            current={current}
            onSelect={() => select(current ? null : row.id)}
          >
            <span>
              <strong><SearchMatch>{row.products.join('、') || '未填写产品名称'}</SearchMatch></strong>
              <small><SearchMatch>{row.order_no}</SearchMatch></small>
            </span>
            <span>
              {engineeringMaterialStatusLabel(row.status)} ·{' '}
              {current ? '核对中' : '核对'} {current ? <UpOutlined aria-hidden /> : <DownOutlined aria-hidden />}
            </span>
          </BusinessCard.Row>
          {current && (
            <MaterialPreview
              key={row.id}
              record={row}
              task={task}
              onOpen={onOpen}
              active={active}
            />
          )}
        </BusinessCard>
      )
    })
  }
  const canViewProduct = hasActionPermission(profile, PermissionCode.PRODUCT_READ)
  return data.items.map((row) => {
    const current = selected === row.id
    const name = row.requested_product_name || row.product_name_snapshot || '未填写产品名称'
    const delivery = unixToDateInputValue(row.planned_delivery_date)
    return (
      <BusinessCard mobile className="mobile-task-workbench__card" key={row.id}>
        <div className="mobile-task-workbench__sales">
          {canViewProduct && row.product_id > 0 && row.product_image_attachment_id > 0 && (
            <ProductAttachmentThumbnail
              item={{
                kind: 'product',
                productID: row.product_id,
                imageAttachmentID: row.product_image_attachment_id,
                name,
                code: row.customer_product_no,
              }}
            />
          )}
          <BusinessCard.Row
            className="mobile-task-workbench__row"
            current={current}
            onSelect={() => select(current ? null : row.id)}
          >
            <span>
              <strong><SearchMatch>{name}</SearchMatch></strong>
              <small><SearchMatch>{row.order_no}</SearchMatch> · {row.customer_name}</small>
              {keyword && [
                ['客户款号', row.customer_product_no],
                ['客户订单号', row.customer_order_no],
                ['产品编号', row.product_code_snapshot],
                ['产品名称', row.product_name_snapshot !== name && row.product_name_snapshot],
              ].map(([label, value]) => matchesSearchText(value, keyword) && (
                <small key={label}>{label} <SearchMatch>{value}</SearchMatch></small>
              ))}
              {delivery && <small>计划交期 {delivery}</small>}
            </span>
            <span>
              {quantity(row.ordered_quantity, row.unit_name)}
              <small>{SALES_SUMMARY_STATUSES.find((item) => item.value === row.lifecycle_status)?.label || '待核对'}</small>
            </span>
            {current ? <UpOutlined aria-hidden /> : <DownOutlined aria-hidden />}
          </BusinessCard.Row>
        </div>
        {current && <SalesCheck row={row} profile={profile} />}
      </BusinessCard>
    )
  })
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
  searchTarget,
}) {
  const kind = option.value
  const active = visible && !coveredByDetail
  const search = kind === 'materials' ? BUSINESS_SEARCH_SCOPES.engineering : {
    placeholder: '订单号、产品或款号',
    searchHint: '可搜索：订单号、客户订单号、产品名称或编号、客户款号',
  }
  const [period, setPeriod] = useState('month')
  const range = kind === 'payments' ? readPaymentSummaryPeriod(new URLSearchParams({ 'payments.period': period })) : null
  const key = JSON.stringify([adminAccessRequestIdentity(profile), kind, range])
  const { page, loading, appending, error, appendError, loadMore, reload } = useAppendPages({
    active,
    queryKey: key,
    refreshKey,
    getItemKey: kind === 'payments' ? (row) => row.currency : undefined,
    errorLabel: '读取业务汇总',
    loadPage: ({ cursor = 0, signal }) => readSummary(kind, '', cursor, signal, range),
  })
  const hasRows = page?.items.length > 0

  return (
    <section
      className="mobile-task-workbench mobile-task-workbench__summary"
      hidden={!visible}
      id={option.panelId}
      role="tabpanel"
      aria-labelledby={option.tabId}
    >
      {kind === 'payments' ? (
        <div className="mobile-task-workbench__query">
          <FilterChipGroup
            aria-label="收付款期间"
            options={PAYMENT_SUMMARY_PERIOD_PRESETS}
            value={period}
            onChange={(value) => {
              setPeriod(value)
              scrollRef.current?.scrollTo({ top: 0 })
            }}
          />
          <p>{range.dateFrom ? `${range.dateFrom} 至 ${range.dateTo}` : '全部历史'} 已入账</p>
        </div>
      ) : (
        <MobileListSearch
          key={`search:${key}`}
          triggerContainer={searchTarget}
          active={visible}
          scope={option.label}
          aria-label={`搜索${option.label}`}
          placeholder={search.placeholder}
          searchHint={search.searchHint}
          loadPage={({ keyword, cursor = 0, signal }) => readSummary(kind, keyword, cursor, signal)}
          renderPage={(data, keyword) => (
            <div className="mobile-task-workbench mobile-task-workbench__summary">
              <SummaryRows {...{ kind, data, keyword, tasks, onOpen, profile, active }} />
            </div>
          )}
        />
      )}
      {loading && !hasRows && <AppEmpty state="loading" description="正在读取汇总…" />}
      {error && (
        <AppEmpty state="error" description={error}>
          <Button className="erp-icon-action" icon={recordActionIcons.reload} onClick={reload}>重试</Button>
        </AppEmpty>
      )}
      {page && !hasRows && !loading && !error && (
        <AppEmpty description={summaryEmptyDescription(kind, range)} />
      )}
      {hasRows && (
        <SummaryRows
          profile={profile}
          range={range}
          refreshKey={refreshKey}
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
