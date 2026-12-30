import React from 'react'
import { DownOutlined, RightOutlined } from '@ant-design/icons'
import BusinessCopyButton, { BusinessCopyField } from '../business-list/BusinessCopyButton.jsx'
import { ProductionWIPStatus } from '@/common/consts/statuses.generated.mjs'
import { progressQuantity, progressStatusLabel } from '../../utils/businessProgress.mjs'
import './progressDetailRecords.css'

export function ProgressBatches({ batches, hasMore, quality = false }) {
  // 仅待检与不合格属于质检关注项，其他工序状态不能推导出质检结论。
  const rows = quality ? batches.filter(({ status }) =>
    status === ProductionWIPStatus.REJECTED || status === ProductionWIPStatus.WAITING_QUALITY) : batches
  return (
    <div className="erp-progress-batches">
      {rows.length ? (
        <table
          data-table-lines="appearance"
          className={`erp-progress-grid ${quality ? 'erp-order-quality' : 'erp-order-batches'}`}
          aria-label={quality ? '待检与不合格批次' : '工序批次'}
        >
          <thead>
            <tr><th>批次</th><th>工序</th><th className="erp-progress-amount">数量</th>
              {!quality && <th className="erp-batch-date">更新日期</th>}
              <th>{quality ? '质检状态' : '状态'}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((record) => (
              <tr key={record.id}>
                <td>
                  <BusinessCopyField label="工序批次" value={record.number}>{record.number || '未提供批次号'}</BusinessCopyField>
                  {!quality && record.date && <small className="erp-batch-date-inline">更新 {record.date}</small>}
                </td>
                <td>{record.label || '未提供工序'}</td>
                <td className="erp-progress-amount">{progressQuantity(record.quantity)} {record.unit}</td>
                {!quality && <td className="erp-batch-date">{record.date || '—'}</td>}
                <td>
                  <span className={record.status === ProductionWIPStatus.REJECTED ? 'erp-progress-danger' :
                    record.status === ProductionWIPStatus.WAITING_QUALITY ? 'erp-progress-warning' : undefined}
                  >
                    {progressStatusLabel(record.status, 'wip_batch')}
                  </span>
                  {record.note && <small>返工原因：{record.note}</small>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="erp-progress-hint">{quality ? '当前明细中没有待检或不合格批次。' : '暂无工序批次'}</p>}
      {hasMore && <p className="erp-progress-hint">{quality ? '仅列出前 100 条工序批次中的待检和不合格记录。' : '已显示前 100 条工序批次。'}</p>}
    </div>
  )
}

export function ProgressProductionOrders({ records, hasMore, onOpen, expandedID, renderDetail }) {
  if (!records.length) return <p className="erp-progress-hint">暂无关联生产单</p>
  return (
    <>
      <table className="erp-progress-grid erp-progress-production-orders" data-table-lines="appearance" aria-label="关联生产单">
        <thead>
          <tr><th scope="col">生产单号</th><th scope="col">状态</th><th scope="col">计划结束</th></tr>
        </thead>
        <tbody>
          {records.map((record) => {
            const selectable = onOpen && Number.isSafeInteger(record.id) && record.id > 0
            const expanded = selectable && expandedID === record.id
            const number = String(record.number ?? '').trim() || '未记录生产单号'
            return (
              <React.Fragment key={record.id}>
                <tr>
                  <th scope="row">
                    {selectable ? (
                      <button
                        data-business-cell-interaction="expand"
                        type="button"
                        className="erp-progress-production-summary"
                        data-progress-production-id={record.id}
                        aria-expanded={expanded}
                        aria-label={`生产单 ${number}`}
                        onClick={() => onOpen(record)}
                      >
                        {expanded ? <DownOutlined /> : <RightOutlined />}
                        <strong>{number}</strong>
                      </button>
                    ) : <strong>{number}</strong>}
                    <BusinessCopyButton label="生产单号" value={record.number} />
                    {record.note && <small>{record.note}</small>}
                  </th>
                  <td>{progressStatusLabel(record.status)}</td>
                  <td>{record.date || '未记录'}</td>
                </tr>
                {expanded && <tr><td colSpan={3}>{renderDetail(record)}</td></tr>}
              </React.Fragment>
            )
          })}
        </tbody>
      </table>
      {hasMore && <p className="erp-progress-hint">已显示前 100 条生产单。</p>}
    </>
  )
}
