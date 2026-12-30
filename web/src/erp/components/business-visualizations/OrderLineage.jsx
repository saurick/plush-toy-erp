import React, { useState } from 'react'
import { ApartmentOutlined } from '@ant-design/icons'
import { Grid } from 'antd'
import WorkSectionHeading from '../WorkSectionHeading.jsx'
import DocumentTopology from '@/common/components/diagram/DocumentTopology.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import DocumentStatusHistory from '../business-list/DocumentStatusHistory.jsx'
import { isHistoryDocumentType } from '../../utils/auditEvidence.mjs'
import { Dwell, dwellLabel } from './DeliverySignals.jsx'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { BusinessCopyField } from '../business-list/BusinessCopyButton.jsx'
import { orderLineageStages, progressQuantity, progressStatusLabel } from '../../utils/businessProgress.mjs'
import { engineeringMaterialStatusLabel } from '../../utils/engineeringMaterialTask.mjs'
import './orderLineage.css'

const stateLabels = {
  POSTED: '已过账',
  SETTLED: '已结清',
  REVERSED: '已冲正',
  PASSED: '已通过',
  SUBMITTED: '已提交',
  APPROVED: '已批准',
  confirmed: '已确认',
  approved: '已批准',
  SHIPPED: '已出货',
  DRAFT: '草稿',
  CANCELLED: '已取消',
}
const releaseLabels = { PENDING: '待财务放行', APPROVED: '财务已放行', REJECTED: '财务已驳回' }
const inspectionLabels = { PASS: '合格', CONCESSION: '让步接收', REJECT: '不合格' }

export function lineageDocumentStatus(doc) {
  if (doc.document_type === 'wip_return') return '已回货'
  if (doc.document_type === 'material_review') return engineeringMaterialStatusLabel(doc.status)
  if (doc.document_type === 'shipment') return doc.status === 'SHIPPED' ? '仓库已出货' : doc.status === 'CANCELLED' ? '已取消' : '仓库未出货'
  if (['wip_batch', 'allocation'].includes(doc.document_type)) return progressStatusLabel(doc.status, doc.document_type)
  if (doc.status === 'REJECTED') return doc.document_type.endsWith('_inspection') ? '不合格' : '已驳回'
  return stateLabels[doc.status] || progressStatusLabel(doc.status)
}

function evidence(doc, deliveryKnown) {
  const parts = []
  if (doc.invoice_difference) parts.push('最近三单核对有差异')
  if (doc.customer_inspection) parts.push('客户出货验货')
  if (doc.document_type === 'shipment') {
    parts.push(releaseLabels[doc.detail] || '放行状态待核对')
    if (doc.status === 'SHIPPED' && !deliveryKnown) return [...parts, '出货关联待核对'].join(' · ')
    if (doc.status === 'SHIPPED' && !doc.quantity) parts.push('按明细核对实发量')
  } else if (doc.document_type.endsWith('_inspection')) {
    if (doc.detail) parts.push(inspectionLabels[doc.detail] || '判定待核对')
  } else if (doc.document_type === 'material_issue') {
    parts.push(doc.detail === 'MATERIAL_RETURN' ? '退料' : '领料')
  } else if (doc.document_type === 'production_exception') {
    parts.push({ PENDING: '待执行', APPLIED: '已执行', REVERSED: '已撤销' }[doc.detail] || '执行待核对')
  } else if (doc.document_type === 'allocation') {
    parts.push(`收款单${stateLabels[doc.detail] || '状态待核对'}`)
  } else if (doc.detail) parts.push(doc.detail)
  if (doc.quantity) {
    const prefix = { shipment: '实发 ', production_order: '计划 ' }[doc.document_type] || ''
    parts.push(`${prefix}${progressQuantity(doc.quantity)} ${doc.unit || ''}`.trim())
  }
  return parts.join(' · ') || '—'
}

export function OrderLineageDocuments({
  trace,
  stages,
  deliveryKnown,
  title = '关联单据',
  showFinanceScopeNote = false,
}) {
  const shown = stages || trace.stages
  const count = shown.reduce((sum, stage) => sum + stage.document_count, 0)
  const rows = shown.flatMap((stage) => stage.documents.map((doc) => ({ doc, stage: stage.stage_key })))
  const stageKeys = new Set(shown.map((stage) => stage.stage_key))
  const hasMoney =
    (stageKeys.has('sales_order') && trace.sales_amounts_visible) ||
    ((stageKeys.has('procurement') || stageKeys.has('production')) && trace.procurement_amounts_visible) ||
    (stageKeys.has('finance') && trace.settlement_amounts_visible)
  const moneyColumns = hasMoney ? [
    ['unit_price_text', '单价'],
    ['amount_text', '金额'],
    ['balance_text', '未结余额'],
  ].filter(([field]) => rows.some(({ doc }) => doc[field])) : []
  const notes = [
    showFinanceScopeNote && !trace.finance_visible && '当前岗位范围不含财务结算段',
    (stageKeys.has('procurement') || stageKeys.has('production')) && !trace.procurement_amounts_visible && '当前岗位不显示采购金额与委外加工费',
    stageKeys.has('finance') && trace.finance_visible && !trace.settlement_amounts_visible && '当前岗位不显示结算金额与未结余额',
    shown.some((stage) => stage.truncated) && '每阶段最多显示最近 50 条，数量按全部可见记录统计。',
  ].filter(Boolean)

  return (
    <section className="work-section-card order-lineage-docs" aria-label={title}>
      <WorkSectionHeading as="h4" icon={ApartmentOutlined} aria-live="polite" title={<>{title}（{rows.length === count ? `${count} 份` : `${rows.length} / ${count} 份`}）</>} />
      {notes.length > 0 && (
        <div className="order-lineage-docs__notes">
          {notes.map((note) => <p key={note}>{note}</p>)}
        </div>
      )}
      {rows.length ? (
        <AppReadTable className="order-lineage__table" aria-label="关联单据血缘清单">
          <thead>
            <tr>
              <th>单据与上游</th>
              <th>事实摘要</th>
              {moneyColumns.map(([field, label]) => <th className="order-lineage__money" key={field}>{label}</th>)}
              <th>状态与日期</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ doc, stage }) => (
              <tr key={`${doc.document_type}:${doc.id}`}>
                <th scope="row">
                  {orderLineageStages[stage].documents[doc.document_type]}
                  <strong>
                    <BusinessCopyField label="本单号" value={doc.number}>
                      {doc.number || (doc.document_type === 'material_review' ? `申请记录 ${doc.id}` : '未记录单号')}
                    </BusinessCopyField>
                  </strong>
                  {doc.upstream_number && <small>上游 · <BusinessCopyField label="上游单号" value={doc.upstream_number} /></small>}
                </th>
                <td>{evidence(doc, deliveryKnown)}</td>
                {moneyColumns.map(([field, label]) => (
                  <td key={field} className="order-lineage__money">
                    <span aria-hidden="true">{label}</span>
                    {doc[field] || '—'}
                  </td>
                ))}
                <td>
                  {lineageDocumentStatus(doc)} <Dwell record={doc} />
                  <small>{doc.business_date || '未记录日期'}</small>
                </td>
              </tr>
            ))}
          </tbody>
        </AppReadTable>
      ) : (
        <p className="order-lineage-docs__empty">本阶段暂无可见单据</p>
      )}
    </section>
  )
}

const historyTypes = {
  incoming_inspection: 'quality_inspection',
  production_inspection: 'quality_inspection',
  production_exception: 'production_exception_decision',
  material_review: 'engineering_material_request',
  advance: 'finance_payment',
}
const relations = {
  requests: '申请',
  purchases: '采购',
  sources: '来源',
  produces: '生产',
  ships: '出货',
  receives: '收货',
  inspects: '质检',
  returns: '退回',
  adjusts: '调整',
  issues: '领料',
  batch: '工序批次',
  transfer: '转序',
  packing: '包装',
  split: '拆批',
  rework: '返工',
  reinspect: '复检',
  exception: '异常决定',
  inbound: '入库',
  restart: '返工开批',
  allocate: '分摊',
  contract: '委外',
  receive_outsource: '回货',
  advance: '预收',
  receivable: '应收',
  invoice: '开票',
  allocate_payment: '核销',
}

export function LineageExplorer({ trace, deliveryKnown, mobile, adminProfile }) {
  const screens = Grid.useBreakpoint()
  const [view, setView] = useState('graph')
  const [selected, select] = useState('')
  if (mobile || screens.md === false || (screens.md == null && globalThis.matchMedia?.('(max-width: 767px)').matches) || !trace.nodes?.length) {
    return <OrderLineageDocuments trace={trace} deliveryKnown={deliveryKnown} title="全生命周期关联单据" showFinanceScopeNote />
  }
  const nodes = new Map(trace.nodes.map((doc) => [doc.node_key, doc]))
  const doc = nodes.get(selected)
  const edges = trace.edges.map((edge) => ({ ...edge, label: relations[edge.relation] }))
  const type = historyTypes[doc?.document_type] || doc?.document_type
  const stages = trace.stages.map((stage) => ({
    label: orderLineageStages[stage.stage_key].label,
    note: !stage.readable ? '不在查看范围' : stage.truncated ? `仅显示 50 / ${stage.document_count}` : `${stage.document_count} 份${stage.restricted ? ' · 部分受限' : ''}`,
    nodes: stage.documents.map((item) => {
      const danger = item.invoice_difference || item.status === 'REJECTED' || item.dwell_level === 'blocked' || item.document_type === 'production_rework' ||
        (item.document_type === 'shipment' && !deliveryKnown)
      const warning = item.dwell_level === 'warning' || (item.document_type === 'production_exception' && item.detail === 'PENDING') ||
        edges.some((edge) => edge.to_key === item.node_key && edge.is_loop)
      return {
        key: item.node_key,
        label: item.customer_inspection ? '客户出货验货' : orderLineageStages[stage.stage_key].documents[item.document_type],
        number: item.number || '未编单号',
        status: item.invoice_difference ? '三单差异' : lineageDocumentStatus(item),
        metric: [item.quantity && `${item.quantity} ${item.unit || ''}`, dwellLabel(item)].filter(Boolean).join(' · ') || item.business_date,
        tone: danger ? 'danger' : warning ? 'warning' : '',
      }
    }),
  }))
  return (
    <section className="order-lineage" aria-label="全生命周期单据血缘">
      <Segmented
        aria-label="血缘视图"
        value={view}
        options={[{ value: 'graph', label: '血缘拓扑' }, { value: 'list', label: '单据清单' }]}
        onChange={setView}
      />
      {view === 'list' ? <OrderLineageDocuments trace={trace} deliveryKnown={deliveryKnown} showFinanceScopeNote /> : (
        <>
          {trace.truncated && <span>每阶段仅绘制最近 50 份可见单据及其相互关联。</span>}
          {!trace.finance_visible && <span>当前岗位范围不含财务结算段</span>}
          {trace.restricted && <span>部分资料受限，仅展示当前可查的关联。</span>}
          <DocumentTopology stages={stages} edges={edges} selected={selected} onSelect={(key) => select(key === selected ? '' : key)}>
            {doc && (
              <div aria-live="polite">
                <strong>{doc.number || '未编单号'} · {lineageDocumentStatus(doc)}</strong>
                <p>{evidence(doc, deliveryKnown)} <Dwell record={doc} /> {doc.amount_text} {doc.balance_text && `未结 ${doc.balance_text}`}</p>
                {edges.filter((edge) => [edge.from_key, edge.to_key].includes(selected)).map((edge, index) => (
                  <div key={index}>
                    {nodes.get(edge.from_key).number || '用料申请'} → {nodes.get(edge.to_key).number || '用料申请'} · {edge.label} {edge.quantity} {edge.unit}
                  </div>
                ))}
                {doc.transitions?.length > 0 ? (
                  <ol className="erp-batch-transitions" aria-label="批次状态记录">
                    {doc.transitions.map((change, index) => (
                      <li key={index}>
                        <strong>{progressStatusLabel(change.status, 'wip_batch')}</strong> · {new Date(change.at * 1000).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}
                      </li>
                    ))}
                  </ol>
                ) : isHistoryDocumentType(type)
                  ? <DocumentStatusHistory key={selected} inline type={type} id={doc.id} profile={adminProfile} />
                  : <p>该类记录暂无单据状态时间轴，可点选关联单据核对。</p>}
              </div>
            )}
          </DocumentTopology>
        </>
      )}
    </section>
  )
}
