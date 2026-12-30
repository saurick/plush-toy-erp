import React from 'react'
import { SwapOutlined } from '@ant-design/icons'
import WorkSectionHeading from '../WorkSectionHeading.jsx'
import DeliveryDumbbell from '@/common/components/diagram/DeliveryDumbbell.jsx'

const states = { on_track: '正常', buffer_warning: '缓冲预警', overdue_blocked: '进度受阻' }
const changes = { pending: '改期待审', confirmed: '已确认改期', no_remainder: '已无余量', source_closed: '来源已结束', quantity_reopened: '余量重开' }

export function dwellLabel(record) {
  if (record.dwell_hours == null) return ''
  const label = { normal: '停留', warning: '关注', blocked: '超期' }[record.dwell_level]
  return `${label} ${record.dwell_hours === 0 ? '不足 1' : record.dwell_hours} 小时`
}

export function Dwell({ record }) {
  return record.dwell_hours == null ? null : <span className="erp-dwell" data-level={record.dwell_level}>{dwellLabel(record)}</span>
}

export function DeliverySignal({ row, detail = false }) {
  const original = row.original_due_date || row.line?.original_due_date
  const change = row.latest_delivery_change_status
  const pending = row.delivery_change_pending || row.line?.delivery_change_pending
  // 逾期已在整单行、电脑摘要或手机顶栏标明，正文只补充改期依据。
  const health = row.overdue ? (detail ? null : '已逾期') : states[row.delivery_health]
  const changed = original && row.due_date && original !== row.due_date
  const pendingOnly = pending && !detail && !changed && !row.overdue && row.delivery_health !== 'overdue_blocked'
  if (!changed && !health && !(detail ? change : pending)) return null
  return (
    <span>
      {health && !pendingOnly && <span className="erp-delivery-health" data-state={row.delivery_health}>● {health}</span>}
      {changed && (
        <>
          {detail && <span>原交期 {original} → 现交期 {row.due_date} </span>}
          <DeliveryDumbbell original={original} current={row.due_date} />
        </>
      )}
      {pending && !detail && <span className="erp-delivery-pending">改期待审</span>}
      {detail && change && (
        <span> 第 {row.latest_delivery_change_line} 行 · {changes[change]} · 申请交期 {row.latest_requested_due_date} · {row.latest_delivery_change_reason}</span>
      )}
    </span>
  )
}

export function OutsourcingFlows({ rows = [] }) {
  if (!rows.length) return null
  const batches = new Set()
  return (
    <section className="erp-flow-records" aria-label="委外发回核对">
      <WorkSectionHeading flat icon={SwapOutlined} title="委外发回核对" />
      <span>发料与回货按各自单位列示</span>
      {rows.map((item) => {
        const first = item.batch_no && !batches.has(item.batch_no)
        if (first) batches.add(item.batch_no)
        const unit = item.batch_no ? item.batch_unit : item.unit
        return (
          <div className="erp-flow-records__item" key={item.item_id}>
            <strong>{item.order_no} · 第 {item.line_no} 行</strong>
            {item.batch_no && <span>批次 {item.batch_no}</span>}
            <div className="erp-flow-records__quantities">
              {item.issued_quantity && <span>已发料 {item.issued_quantity} {item.unit}</span>}
              {item.returned_quantity && (!item.batch_no || first) && <span>净回货 {item.returned_quantity} {unit}</span>}
              {(!item.batch_no || first) && (
                <>
                  {(item.batch_no || item.returned_quantity) && <span>{item.good_quantity ? `回货良品 ${item.good_quantity} ${unit}` : '良品待核对'}</span>}
                  {item.outstanding_quantity && <b>合同未回 {item.outstanding_quantity} {item.unit}</b>}
                  {item.in_transit_quantity && <b>外发未回 {item.in_transit_quantity} {unit}</b>}
                  {item.dwell_hours != null && <span>{item.batch_no ? '外发' : '合同首发至今 '}<Dwell record={item} /></span>}
                </>
              )}
            </div>
          </div>
        )
      })}
    </section>
  )
}
