import React, { useId } from 'react'
import { CheckCircleOutlined, InfoCircleOutlined } from '@ant-design/icons'
import { progressMetricDetails, progressStages } from '../../utils/businessProgress.mjs'
import { ProgressBatches } from './ProgressDetailRecords.jsx'
import { ProgressAttention } from './ProgressCompactContent.jsx'
import OrderLineage from './OrderLineage.jsx'
import ProgressMetricHint from './ProgressMetricHint.jsx'

const labels = {
  engineering: '产品明细',
  production: '生产单 · 工序批次',
  quality: '质检批次',
  shipment: '逐款交付',
}

export default function OrderInlineProgress({ data, renderRecords }) {
  const { row, access, sections, has_more: more } = data
  const id = useId()
  const stages = progressStages(row, access)
  const available = stages.filter((stage) => {
    if (stage.key === 'production') return (access.production && sections.production) || (access.wip && sections.batches)
    return !stage.disabled && sections[stage.section]
  }).map((stage) => stage.key)
  const details = (key) => {
    if (key === 'quality') {
      return <ProgressBatches quality batches={sections.batches} hasMore={more.batches} />
    }
    if (key === 'production') {
      return (
        <>
          {access.production && sections.production && <><h4>生产单</h4>{renderRecords('production')}</>}
          {access.wip && sections.batches && <><h4>工序批次</h4>{renderRecords('batches')}</>}
        </>
      )
    }
    return renderRecords(key === 'materials' ? 'materials' : 'lines', key)
  }
  return (
    <div className="erp-progress-overview erp-order-inline">
      <OrderLineage key={row.id} trace={data.lineage} deliveryKnown={row.delivery_known} />
      <section className="erp-progress-overview-attention" aria-label="本单卡点">
        <ProgressAttention row={row} access={access} compact />
      </section>
      <section className="erp-progress-overview-stages" aria-label="阶段进度">
        {stages.map((stage) => {
          const { key, label, percent } = stage
          const enabled = available.includes(key)
          const metric = progressMetricDetails(row, key, access)
          const panel = `${id}-${key}`
          const productionOnly = key === 'production' && access.production && !access.wip
          const material = key === 'materials' && enabled
          const caption = productionOnly ? '生产单' : labels[key]
          const value = productionOnly ? `${row.production_orders} 张单` : material ? metric.value : stage.text
          const filled = material && row.material_total > 0 && row.material_pending === 0
          return (
            <div key={key} className={`erp-order-stage ${filled ? 'is-complete' : stage.tone || ''}`} data-progress-stage={key}>
              <div className="erp-order-stage-heading">
                <div className="erp-order-stage-summary">
                  <strong>{label}</strong>
                  {caption && <span className="erp-order-stage-kind">{caption}</span>}
                  {percent !== undefined && (
                    <span
                      className="erp-progress-overview-track"
                      role="progressbar"
                      aria-label={`${label}进度`}
                      aria-valuenow={Math.round(percent)}
                      aria-valuetext={metric.value}
                    >
                      <i style={{ width: `${percent}%` }} />
                    </span>
                  )}
                  <span className="erp-order-stage-value">{filled && <CheckCircleOutlined />} {value}</span>
                </div>
                {metric && <ProgressMetricHint row={row} metric={metric}><InfoCircleOutlined />{material && ' 核对口径'}</ProgressMetricHint>}
              </div>
              {enabled && <div id={panel} className="erp-order-stage-body">{details(key)}</div>}
            </div>
          )
        })}
      </section>
    </div>
  )
}
