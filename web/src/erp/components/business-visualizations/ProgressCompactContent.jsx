import React, { useCallback, useState } from 'react'
import { Tag } from 'antd'
import { CheckCircleOutlined, ClockCircleOutlined, DownOutlined, RightOutlined, FileTextOutlined, InfoCircleOutlined } from '@ant-design/icons'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import SearchMatch from '@/common/components/SearchMatch'
import ProductIdentity, { ProductThumbnail } from '../master-data/ProductIdentity.jsx'
import BusinessProductGallery from '../media/BusinessProductGallery.jsx'
import BusinessSourceDocument from '../business-list/BusinessSourceDocument.jsx'
import { BusinessCopyField } from '../business-list/BusinessCopyButton.jsx'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import { canReadDocumentProductGallery, DOCUMENT_PRODUCT_SOURCES } from '../../utils/businessProductGallery.mjs'
import ProgressMetricHint from './ProgressMetricHint.jsx'
import { VisualizationStatus } from './BusinessVisualizationFrame.jsx'
import { WorkflowTaskBlockedTag } from '../workflow/WorkflowTaskBlocker.jsx'
import BusinessImagePlaceholder from '../media/BusinessImagePlaceholder.jsx'
import WorkflowTaskReason from '../workflow/WorkflowTaskReason.jsx'
import {
  missingProgressDate,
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
import { DeliverySignal } from './DeliverySignals.jsx'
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

export function ProgressDocumentStatus({ status }) {
  return <Tag>{progressStatusLabel(status)}</Tag>
}

export function ProgressDocumentNumber({ number, view, children, className, sourceID }) {
  return (
    <BusinessCopyField label={view === 'production' ? '生产单号' : '订单号'} value={number} className={className}>
      {sourceID && number ? <BusinessSourceDocument type={view === 'production' ? 'PRODUCTION_ORDER' : 'SALES_ORDER'} id={sourceID} number={number} showType={false} /> : <SearchMatch>{children ?? number?.trim()}</SearchMatch>}
    </BusinessCopyField>
  )
}

export function ProgressIdentity({ row, showStatus = true, loadGalleryProducts, sourceID }) {
  const identity = progressIdentityPresentation(row)
  const product = <SearchMatch>{identity.product}</SearchMatch>
  const content = (
    <span className="erp-progress-identity">
      <span className="erp-progress-identity-heading">
        <strong>{product}</strong>
        {showStatus && <ProgressDocumentStatus status={row.status} />}
        {row.view === 'production' && row.unlinked && <Tag color="blue" className="erp-progress-unlinked-tag">独立备库</Tag>}
      </span>
      <span className="erp-progress-reference-row">
        <ProgressDocumentNumber sourceID={sourceID} number={row.order_no} view={row.view} className="erp-progress-reference">{identity.reference}</ProgressDocumentNumber>
        <span className="erp-progress-customer"><SearchMatch>{identity.customer}</SearchMatch></span>
      </span>
    </span>
  )
  return <ProgressProductIdentity row={row} compact loadGalleryProducts={loadGalleryProducts}>{content}</ProgressProductIdentity>
}

export function ProgressDue({ row, snapshotAt, showLabel = false, compact = false }) {
  const due = progressDue(row, snapshotAt)
  const showStatusLabel = Boolean(row.active && due.label && (!compact || due.tone))
  return (
    <span
      className={`erp-progress-due${due.tone ? ` erp-progress-${due.tone}` : ''}`}
    >
      {row.view === 'orders' && <DeliverySignal row={row} />}
      {showLabel && (due.date || row.view === 'production') && <span>{row.view === 'orders' ? '交期' : '计划结束'}</span>}
      {showStatusLabel && !(row.view === 'orders' && row.overdue && due.label === '已逾期') && <strong>{due.label}</strong>}
      {due.date ? (
        showStatusLabel ? <span>{due.date}</span> : <strong className="erp-progress-due-date">{due.date}</strong>
      ) : !showStatusLabel ? (
        <span>{missingProgressDate(row.view)}</span>
      ) : null}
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

export function deliveryPercentText(percent) {
  if (percent > 0 && percent < 0.1) return '<0.1%'
  if (percent > 99.9 && percent < 100) return '>99.9%'
  return `${Number(percent.toFixed(1))}%`
}

export function ProgressOrderDelivery({ row, remainingOnly = false }) {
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
            {!remainingOnly && <span>订购 {progressQuantity(row.ordered_quantity)} {row.unit}</span>}
            <ProgressMetricHint row={row} metric={progressDeliveryDetails(row)}>
              {remainingOnly ? '核对口径' : `已出 ${row.shipped_quantity == null ? '待核对' : `${progressQuantity(row.shipped_quantity)} ${row.unit}`}`}
            </ProgressMetricHint>
            <span>待交 {row.remaining_quantity == null ? '待核对' : `${progressQuantity(row.remaining_quantity)} ${row.unit}`}</span>
          </>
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

function productionBatchPills(row) {
  if (row.view !== 'production') return []
  const items = []
  if (row.rejected_batches > 0) items.push({ key: 'rejected', text: `不合格 ${row.rejected_batches}` })
  if (row.waiting_batches > 0) items.push({ key: 'waiting', text: `待检 ${row.waiting_batches}` })
  if (row.outsourced_batches > 0) items.push({ key: 'outsourced', text: `委外 ${row.outsourced_batches}` })
  if (row.in_progress_batches > 0) items.push({ key: 'in-progress', text: `在制 ${row.in_progress_batches}` })
  if (row.planned_batches > 0) items.push({ key: 'planned', text: `待开 ${row.planned_batches}` })
  return items
}

export function ProgressDelivery({
  row,
  showLabel = true,
  showProgress = false,
  onOpenDetails,
}) {
  const delivery = progressDelivery(row)
  const batchPills = showProgress ? productionBatchPills(row) : []
  return (
    <span className="erp-progress-delivery">
      <span className="erp-progress-delivery-copy">
        {(showLabel || delivery.percent == null) && <span>{delivery.label}</span>}
        {onOpenDetails &&
        (row.ordered_quantity === null ||
          (row.shipped_quantity === null && row.view === 'orders')) ? (
            <button
              type="button"
              className="erp-icon-action erp-progress-quantity-detail"
              onClick={onOpenDetails}
            >
              {recordActionIcons.view}
              查看明细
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
      {batchPills.length > 0 && (
        <span className="erp-progress-batch-summary" aria-label="批次状态分布">
          {batchPills.map((pill) => (
            <span key={pill.key} className={`erp-progress-batch-chip is-${pill.key}`}>
              {pill.text}
            </span>
          ))}
        </span>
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
  // 未排期行在交付状态说明缺值。已关闭、已取消等行仍需在日期列说明原因。
  const due = row.line.delivery_status === 'undated' ? '—'
    : row.line.delivery_date_requires_review ? '交期待核对' : row.due_date || '未排交期'
  const original = row.line.original_due_date
  const notes = original && original !== row.due_date ? `原承诺 ${original}` : ''
  return <span><span className="erp-progress-line-date">{due}</span><DeliverySignal row={row} />{notes ? <small className="erp-progress-line-due-note">{notes}</small> : null}</span>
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
          data-business-cell-interaction="expand"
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
      <span className="erp-material-code-inline"><BusinessCopyField label="材料编码" value={record.number}>{record.number || '未记录编码'}</BusinessCopyField></span>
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
                  <td className="erp-material-code"><BusinessCopyField label="材料编码" value={record.number}>{record.number || '未记录编码'}</BusinessCopyField></td>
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

export function ProgressBlocker({ row, access, inList }) {
  if (!access.tasks || !(row.blocked || (row.overdue && row.open_tasks > 0))) return null
  return (
    <section
      className={`erp-progress-overview-attention erp-order-blocker${row.blocked ? ' is-blocked' : ' is-overdue'}`}
      aria-label="本单卡点"
    >
      <ProgressAttention row={row} access={access} compact showOwner={!inList} />
    </section>
  )
}

export function ProgressAttention({ row, access, compact = false, showOwner = true, waiting = false, suffix, showOwnerWithoutTasks = true, showReason = true }) {
  const attention = progressAttention(row, access)
  const countLabel = attention.taskCount > 1 ? `${attention.taskCount} 项待办` : ''
  if (compact) {
    const detail = showOwner && attention.detail ? `${attention.detail}${countLabel ? ` · 共 ${countLabel}` : ''}` : ''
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
  return (
    <span
      className={`erp-progress-attention${attention.blocked ? ' is-blocked' : ''}${!showReason ? ' erp-progress-attention--table' : ''}`}
    >
      <strong title={!showReason && attention.reason ? attention.reason : undefined}>
        {attention.blocked ? (showReason ? '受阻 · ' : <WorkflowTaskBlockedTag className="erp-progress-attention-tag" />) : null}
        {attention.title}
      </strong>
      {showReason && attention.reason && (
        <span className="erp-progress-attention-reason">
          {attention.reason}
        </span>
      )}
      {owner && (
        <span className="erp-progress-attention-meta">
          {owner}
          {countLabel && <> · 共 {countLabel}</>}
        </span>
      )}
    </span>
  )
}
