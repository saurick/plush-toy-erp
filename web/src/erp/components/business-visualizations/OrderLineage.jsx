import React, { useState } from 'react'
import FilterChip from '@/common/components/navigation/FilterChip.jsx'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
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

function status(doc) {
  if (doc.document_type === 'material_review') return engineeringMaterialStatusLabel(doc.status)
  if (doc.document_type === 'shipment') return doc.status === 'SHIPPED' ? '仓库已出货' : doc.status === 'CANCELLED' ? '已取消' : '仓库未出货'
  if (doc.document_type === 'allocation') return doc.status === 'POSTED' ? '已核销' : '已冲正'
  if (doc.status === 'REJECTED') return doc.document_type.endsWith('_inspection') ? '不合格' : '已驳回'
  return stateLabels[doc.status] || progressStatusLabel(doc.status)
}

function evidence(doc, deliveryKnown) {
  const parts = []
  if (doc.document_type === 'shipment') {
    parts.push(releaseLabels[doc.detail] || '放行状态待核对')
    if (doc.status === 'SHIPPED' && !deliveryKnown) return [...parts, '出货关联待核对'].join(' · ')
    if (doc.status === 'SHIPPED' && !doc.quantity) parts.push('按明细核对实发量')
  } else if (doc.document_type.endsWith('_inspection')) {
    if (doc.detail) parts.push(inspectionLabels[doc.detail] || '判定待核对')
  } else if (doc.document_type === 'material_issue') {
    parts.push(doc.detail === 'MATERIAL_RETURN' ? '退料' : '领料')
  } else if (doc.document_type === 'allocation') {
    parts.push(`收款单${stateLabels[doc.detail] || '状态待核对'}`)
  } else if (doc.detail) parts.push(doc.detail)
  if (doc.quantity) {
    const prefix = { shipment: '实发 ', production_order: '计划 ' }[doc.document_type] || ''
    parts.push(`${prefix}${progressQuantity(doc.quantity)} ${doc.unit || ''}`.trim())
  }
  return parts.join(' · ') || '—'
}

export default function OrderLineage({ trace, deliveryKnown }) {
  const [choice, select] = useState('')
  const selected = trace.stages.find((stage) => stage.stage_key === choice && stage.readable)
  const shown = selected ? [selected] : trace.stages
  const count = shown.reduce((sum, stage) => sum + stage.document_count, 0)
  const rows = shown.flatMap((stage) => stage.documents.map((doc) => ({ doc, stage: stage.stage_key })))
  const total = trace.stages.reduce((sum, stage) => sum + stage.document_count, 0)
  const hasMoney = trace.sales_amounts_visible || trace.procurement_amounts_visible || trace.settlement_amounts_visible
  return (
    <section className="order-lineage" aria-label="全生命周期单据血缘">
      <h3>全生命周期单据血缘轨道（{trace.stages.length} 阶段）</h3>
      <div role="group" aria-label="筛选关联单据" className="order-lineage__rail">
        <FilterChip selected={!selected} count={total} onClick={() => select('')}>全部可见单据</FilterChip>
        {trace.stages.map((stage, i) => {
          const { label } = orderLineageStages[stage.stage_key]
          const active = stage === selected
          return (
            <FilterChip
              key={stage.stage_key}
              selected={active}
              aria-label={label}
              count={stage.readable ? stage.document_count : undefined}
              disabled={!stage.readable}
              onClick={() => select(active ? '' : stage.stage_key)}
            >
              <span className="order-lineage__stage">
                <strong>{i + 1} · {label}</strong>
                <span>{!stage.readable ? '不在查看范围' : stage.documents.length ? `最近 · ${status(stage.documents[0])}` : '暂无可见记录'}</span>
              </span>
            </FilterChip>
          )
        })}
      </div>
      {!trace.finance_visible && <p>当前岗位范围不含财务结算段</p>}
      {!trace.procurement_amounts_visible && <p>当前岗位不显示采购金额与委外加工费</p>}
      {trace.finance_visible && !trace.settlement_amounts_visible && <p>当前岗位不显示结算金额与未结余额</p>}
      <h3 aria-live="polite">关联单据血缘清单（当前显示 {rows.length} / {count} 份）</h3>
      {shown.some((stage) => stage.truncated) && <p>每阶段最多显示最近 50 条，数量按全部可见记录统计。</p>}
      {rows.length ? (
        <AppReadTable className="order-lineage__table" aria-label="关联单据血缘清单">
          <thead><tr><th>单据与上游</th><th>事实摘要</th>{hasMoney && <th>金额与未结余额</th>}<th>状态与日期</th></tr></thead>
          <tbody>
            {rows.map(({ doc, stage }) => (
              <tr key={`${doc.document_type}:${doc.id}`}>
                <th scope="row">
                  {orderLineageStages[stage].documents[doc.document_type]}
                  <strong>{doc.number || (doc.document_type === 'material_review' ? `申请记录 ${doc.id}` : '未记录单号')}</strong>
                  {doc.upstream_number && <small>上游 · {doc.upstream_number}</small>}
                </th>
                <td>{evidence(doc, deliveryKnown)}</td>
                {hasMoney && <td>{doc.unit_price_text && <small>单价 {doc.unit_price_text}</small>}{doc.amount_text || '—'}{doc.balance_text && <strong>未结 {doc.balance_text}</strong>}</td>}
                <td>{status(doc)}<small>{doc.business_date || '未记录日期'}</small></td>
              </tr>
            ))}
          </tbody>
        </AppReadTable>
      ) : <p>本阶段暂无可见单据</p>}
    </section>
  )
}
