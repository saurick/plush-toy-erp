import React, { useCallback, useState } from 'react'
import { Button, Tag } from 'antd'
import { CheckCircleOutlined, ClockCircleOutlined, DownOutlined, RightOutlined, FileTextOutlined, InfoCircleOutlined } from '@ant-design/icons'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import SearchMatch from '@/common/components/SearchMatch'
import ProductIdentity, { ProductThumbnail } from '../master-data/ProductIdentity.jsx'
import BusinessProductGallery from '../media/BusinessProductGallery.jsx'
import { BusinessCopyField } from '../business-list/BusinessCopyButton.jsx'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import { canReadDocumentProductGallery, DOCUMENT_PRODUCT_SOURCES } from '../../utils/businessProductGallery.mjs'
import ProgressMetricHint from './ProgressMetricHint.jsx'
import { VisualizationStatus } from './BusinessVisualizationFrame.jsx'
import { WorkflowTaskBlockedTag } from '../workflow/WorkflowTaskBlocker.jsx'
import BusinessImagePlaceholder from '../media/BusinessImagePlaceholder.jsx'
import WorkflowTaskReason from '../workflow/WorkflowTaskReason.jsx'
import {
  progressAttention,
  progressDelivery,
  progressDeliveryDetails,
  progressDue,
  progressIdentityPresentation,
  progressLineStatus,
  progressMetricDetails,
  progressQuantity,
  progressStatusLabel,
} from '../../utils/businessProgress.mjs'
import './progressDetailRecords.css'

export function ProgressProductIdentity({ row, compact = false, children, loadGalleryProducts }) {
  const { adminProfile } = useBusinessPageContext() || {}
  const source = row.view === 'production' ? DOCUMENT_PRODUCT_SOURCES.PRODUCTION_ORDER : DOCUMENT_PRODUCT_SOURCES.SALES_ORDER
  const loadProducts = useCallback(
    (options) => loadGalleryProducts(source, row.id, { ...options, includeCanceledSalesLines: false }),
    [loadGalleryProducts, source, row.id]
  )
  const identity = progressIdentityPresentation(row)
  const placeholder = identity.hasProduct && !(row.product_id > 0)
    ? <BusinessImagePlaceholder item={{ name: row.product }} />
    : undefined
  const multiple = row.linked_product_count > 1 && canReadDocumentProductGallery(adminProfile, source) && Boolean(loadGalleryProducts)
  const gallery = multiple ? (
    <BusinessProductGallery
      key={`${source}:${row.id}:${row.updated_at}`}
      products={[{ productID: row.product_id, name: row.product }]}
      productCount={row.linked_product_count}
      title={identity.reference}
      loadProducts={loadProducts}
      compact
      renderThumbnail={(product) => <ProductThumbnail productId={product.productID} name={product.name} code={product.code} preview={false} />}
    >
      {placeholder ?? <ProductThumbnail productId={row.product_id} name={row.product} preview={false} />}
    </BusinessProductGallery>
  ) : undefined
  const content = children ?? identity.product
  return identity.hasProduct ? (
    <ProductIdentity className="erp-progress-product" productId={row.product_id} name={row.product} compact={compact} thumbnail={gallery ?? placeholder}>
      {content}
    </ProductIdentity>
  ) : <span className="erp-progress-product erp-progress-product--empty"><span className="erp-business-image-thumbnail erp-business-image-thumbnail--placeholder" aria-label="未关联产品／物料"><FileTextOutlined aria-hidden="true" /></span>{content}</span>
}

export function ProgressOpenButton({ row, onOpen, children }) {
  const reference = row.line
    ? `${row.order_no} · ${row.product} · 第 ${row.line.line_no} 行`
    : progressIdentityPresentation(row).reference
  return (
    <button
      type="button"
      className="erp-progress-row-open erp-task-title-entry"
      data-task-entry
      aria-label={`查看进度：${reference}`}
      aria-haspopup="dialog"
      onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true })
        onOpen()
      }}
    >
      {children}
    </button>
  )
}

export function ProgressDocumentStatus({ status }) {
  return <Tag>{progressStatusLabel(status)}</Tag>
}

export function ProgressDocumentNumber({ number, view, children, className }) {
  return (
    <BusinessCopyField label={view === 'production' ? '生产单号' : '订单号'} value={number} className={className}>
      <SearchMatch>{children ?? number?.trim()}</SearchMatch>
    </BusinessCopyField>
  )
}

export function ProgressIdentity({ row, showStatus = true, loadGalleryProducts, onOpen }) {
  const identity = progressIdentityPresentation(row)
  const product = <SearchMatch>{identity.product}</SearchMatch>
  const content = (
    <span className="erp-progress-identity">
      <strong>{onOpen ? <ProgressOpenButton row={row} onOpen={onOpen}>{product}</ProgressOpenButton> : product}</strong>
      {showStatus && <ProgressDocumentStatus status={row.status} />}
      <span className="erp-progress-reference-row">
        <ProgressDocumentNumber number={row.order_no} view={row.view} className="erp-progress-reference">{identity.reference}</ProgressDocumentNumber>
        <span className="erp-progress-customer"><SearchMatch>{identity.customer}</SearchMatch></span>
      </span>
    </span>
  )
  return <ProgressProductIdentity row={row} compact loadGalleryProducts={loadGalleryProducts}>{content}</ProgressProductIdentity>
}

export function ProgressDue({ row, snapshotAt, showLabel = false, compact = false }) {
  const due = progressDue(row, snapshotAt)
  return (
    <span
      className={`erp-progress-due${due.tone ? ` erp-progress-${due.tone}` : ''}`}
    >
      {showLabel && <span>{row.view === 'orders' ? '交期' : '计划结束'}</span>}
      {(!compact || due.tone) && <strong>{due.label}</strong>}
      <span>{due.date || '尚未确定'}</span>
    </span>
  )
}

function DeliveryBar({ percent, label, text }) {
  return (
    <span
      className="erp-progress-track"
      role="progressbar"
      aria-label={label}
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={text}
    >
      <i style={{ width: `${percent}%` }} />
    </span>
  )
}

function deliveryPercentText(percent) {
  if (percent > 0 && percent < 0.1) return '<0.1%'
  if (percent > 99.9 && percent < 100) return '>99.9%'
  return `${Number(percent.toFixed(1))}%`
}

export function ProgressOrderDelivery({ row, onOpenDetails }) {
  const delivery = progressDelivery(row)
  const byLine = row.ordered_quantity == null
  const percent = byLine && row.delivery_known && row.product_count > 0 && Number.isSafeInteger(row.delivered_line_count)
    ? (row.delivered_line_count / row.product_count) * 100
    : delivery.percent
  const label = byLine ? '明细交齐比例' : '实际出货比例'
  return (
    <>
      <div className="erp-progress-order-delivery">
        {byLine ? (
          <span>{delivery.text}</span>
        ) : (
          <>
            <span>订购 {progressQuantity(row.ordered_quantity)} {row.unit}</span>
            <ProgressMetricHint row={row} metric={progressDeliveryDetails(row)}>
              已出 {row.shipped_quantity == null ? '待核对' : `${progressQuantity(row.shipped_quantity)} ${row.unit}`}
            </ProgressMetricHint>
            <span>待交 {row.remaining_quantity == null ? '待核对' : `${progressQuantity(row.remaining_quantity)} ${row.unit}`}</span>
          </>
        )}
        {onOpenDetails && (byLine || row.product_count > 1) && (
          <Button size="small" type="link" data-progress-products onClick={onOpenDetails}>查看逐款明细</Button>
        )}
      </div>
      {percent !== undefined && (
        <div className="erp-progress-order-ratio">
          <DeliveryBar percent={percent} label={label} text={delivery.text} />
          <span>{byLine ? '明细交齐' : '已出货'} {deliveryPercentText(percent)}</span>
        </div>
      )}
    </>
  )
}

export function ProgressDelivery({
  row,
  showLabel = true,
  showProgress = false,
  onOpenDetails,
}) {
  const delivery = progressDelivery(row)
  return (
    <span className="erp-progress-delivery">
      <span className="erp-progress-delivery-copy">
        {(showLabel || delivery.percent == null) && <span>{delivery.label}</span>}
        {onOpenDetails &&
        (row.ordered_quantity === null ||
          (row.shipped_quantity === null && row.view === 'orders')) ? (
            <button
              type="button"
              className="erp-progress-quantity-detail"
              onClick={onOpenDetails}
            >
              {delivery.text}
            </button>
        ) : (
          <strong>{delivery.text}</strong>
        )}
      </span>
      {showProgress && Number.isFinite(delivery.percent) && (
        <ProgressMetricHint row={row} metric={progressDeliveryDetails(row)} className="erp-progress-ratio-hint">
          <DeliveryBar
            percent={delivery.percent}
            text={delivery.text}
            label={row.view === 'orders' ? '实际出货比例' : '有效完工比例'}
          />
        </ProgressMetricHint>
      )}
    </span>
  )
}

export function ProgressMetrics({ row, snapshotAt, onOpenDetails }) {
  return (
    <span className="mobile-progress-metrics">
      <ProgressDue row={row} snapshotAt={snapshotAt} showLabel compact />
      <ProgressDelivery row={row} showProgress onOpenDetails={onOpenDetails} />
    </span>
  )
}

export function ProgressLineProduct({ row, children }) {
  return (
    <ProductIdentity
      productId={row.product_id}
      name={row.product}
      code={row.line.customer_product_no}
      copyCode={{ label: '客户款号' }}
      compact
    >
      {children}
    </ProductIdentity>
  )
}

export function ProgressLineRemaining({ row }) {
  return row.line.remaining_quantity === null
    ? '—'
    : `${progressQuantity(row.line.remaining_quantity)} ${row.unit}`
}

export function ProgressLineDueDate({ row }) {
  const due = row.line.delivery_date_requires_review ? '交期待核对' : row.due_date || '未排交期'
  const original = row.line.original_due_date
  const notes = [
    original && original !== row.due_date ? `原承诺 ${original}` : '',
    row.line.delivery_change_pending ? '改期待确认' : '',
  ].filter(Boolean).join(' · ')
  return <span>{due}{notes ? <small className="erp-progress-line-due-note">{notes}</small> : null}</span>
}

export function ProgressLineStatus({ row, snapshotAt }) {
  return <VisualizationStatus status={progressLineStatus(row, snapshotAt)} />
}

function MaterialNameCell({ record, onOpen, expanded }) {
  const name = record.label || '未记录物料名称'
  return (
    <td>
      {onOpen ? (
        <button
          type="button"
          className="erp-material-production-summary"
          aria-label={`${name}的生产单领料 ${record.number}`}
          aria-expanded={expanded}
          data-progress-material-id={record.id}
          onClick={() => onOpen(record)}
        >
          {expanded ? <DownOutlined /> : <RightOutlined />}<span>{name}</span>
        </button>
      ) : <span>{name}</span>}
      <span className="erp-material-unit-inline">（{record.unit || '单位未填'}）</span>
      <span className="erp-material-code-inline">{record.number || '未记录编码'}</span>
      {record.material_replaced && <Tag>已换料</Tag>}
    </td>
  )
}

export function ProgressMaterials({ data, inline, onOpen, savedPending, onFilter, expandedID, renderDetail }) {
  const { row, access, sections, has_more: more } = data
  const [pendingOnly, setPendingOnly] = useState(Boolean(savedPending))
  const rows = sections.materials
  const pending = rows.filter((record) => record.status === 'PENDING')
  const filtered = pendingOnly && pending.length > 0
  const metric = progressMetricDetails(row, 'materials', access)
  const adjusted = rows.some((r) => progressQuantity(r.original_quantity) !== progressQuantity(r.quantity))
  if (!rows.length) return inline ? null : <p className="erp-progress-hint">{metric.value}</p>
  return (
    <section className="erp-material-progress" aria-label="领料明细">
      {(!inline || pending.length > 0) && (
        <div className="erp-material-progress-tools">
          {pending.length > 0 ? (
            <FilterChipGroup
              aria-label="筛选当前领料明细"
              value={filtered ? 'pending' : 'all'}
              options={[
                { value: 'all', label: more.materials ? '已显示' : '全部', count: rows.length },
                { value: 'pending', label: '未领齐', count: pending.length },
              ]}
              onChange={(value) => {
                setPendingOnly(value === 'pending')
                onFilter?.(value === 'pending')
              }}
            />
          ) : <strong>{metric.value}</strong>}
          {!inline && (
            <ProgressMetricHint row={row} metric={metric}>
              <InfoCircleOutlined /> 核对口径
            </ProgressMetricHint>
          )}
        </div>
      )}
      {pending.length > 0 && <p className="erp-progress-hint">未领齐不代表库存缺料。</p>}
      {more.materials && <p className="erp-progress-hint">共 {row.material_total} 项，已显示前 100 项。筛选仅在这 100 项内生效。</p>}
      <table className="erp-progress-grid erp-progress-materials" aria-label="逐项领料核对" data-table-lines="appearance">
        <thead>
          <tr>
            <th>物料<span className="erp-material-code-inline">与编码</span></th>
            <th className="erp-material-code">物料编码</th>
            <th className="erp-progress-amount">{adjusted ? '现计划' : '原计划'}</th>
            <th className="erp-progress-amount">已领</th>
            <th className="erp-material-unit">单位</th>
            <th className="erp-material-result">状态</th>
          </tr>
        </thead>
        <tbody>
          {(filtered ? pending : rows).map((record) => {
            const planned = progressQuantity(record.quantity)
            const original = progressQuantity(record.original_quantity)
            const waiting = record.status === 'PENDING'
            const open = Number.isSafeInteger(record.parent_id) && record.parent_id > 0 ? onOpen : null
            const expanded = Boolean(open && expandedID === record.id)
            return (
              <React.Fragment key={record.id}>
                <tr data-pending={waiting || undefined}>
                  <MaterialNameCell record={record} onOpen={open} expanded={expanded} />
                  <td className="erp-material-code">{record.number || '未记录编码'}</td>
                  <td className="erp-progress-amount">
                    {planned}
                    {planned !== original && <small>原计划 {original}</small>}
                  </td>
                  <td className="erp-progress-amount"><strong>{progressQuantity(record.issued_quantity)}</strong></td>
                  <td className="erp-material-unit">{record.unit || '未填'}</td>
                  <td className="erp-material-result">
                    {waiting ? <ClockCircleOutlined aria-hidden="true" /> : <CheckCircleOutlined aria-hidden="true" />} {progressStatusLabel(record.status)}
                  </td>
                </tr>
                {expanded && (
                  <tr className="erp-material-production-detail">
                    <td colSpan={6}>{renderDetail(record)}</td>
                  </tr>
                )}
              </React.Fragment>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}

export function ProgressAttention({ row, access, compact = false, waiting = false, suffix, onOpenTask, showOwnerWithoutTasks = true }) {
  const attention = progressAttention(row, access)
  const countLabel = attention.taskCount > 1 ? `${attention.taskCount} 项待办` : ''
  if (compact) {
    const detail = attention.detail ? `${attention.detail}${countLabel ? ` · 共 ${countLabel}` : ''}` : ''
    return (
      <span className="erp-progress-attention erp-progress-attention--compact">
        <span className="erp-progress-attention-heading">
          <span className="erp-progress-attention-title">
            <strong>{attention.title}</strong>
            {attention.blocked ? <WorkflowTaskBlockedTag /> : null}
          </span>
          {(detail || suffix) && (
            <span className="erp-progress-attention-owner">
              {detail && <span><SearchMatch>{detail}</SearchMatch></span>}
              {suffix}
            </span>
          )}
        </span>
        <WorkflowTaskReason meta={{ kind: 'blocked', value: attention.reason || (attention.blocked ? '暂无可见说明' : '') }} showLabel={false} waiting={waiting} />
      </span>
    )
  }
  const owner = attention.taskCount > 0 || showOwnerWithoutTasks ? attention.detail : ''
  const taskInTitle = attention.taskCount === 1 && Boolean(onOpenTask)
  const taskActionLabel = taskInTitle ? attention.title : countLabel
  const taskAction = onOpenTask && taskActionLabel ? (
    <Button
      type="link"
      size="small"
      className="erp-progress-task-entry"
      aria-label={`${taskActionLabel}（${row.order_no}）`}
      aria-haspopup={attention.taskID ? undefined : 'dialog'}
      onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true })
        onOpenTask(attention.taskID)
      }}
    >
      {taskActionLabel}
    </Button>
  ) : null
  return (
    <span
      className={`erp-progress-attention${attention.blocked ? ' is-blocked' : ''}`}
    >
      <strong>
        {attention.blocked ? '受阻 · ' : ''}
        {taskInTitle ? taskAction : attention.title}
      </strong>
      {attention.reason && (
        <span className="erp-progress-attention-reason">
          {attention.reason}
        </span>
      )}
      {owner && (
        <span>
          {owner}
          {countLabel && <> · {taskAction || `共 ${countLabel}`}</>}
        </span>
      )}
    </span>
  )
}
