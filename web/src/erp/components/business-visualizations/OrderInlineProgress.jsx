import React, { useId, useState } from 'react'
import { ApartmentOutlined, ArrowRightOutlined, CarOutlined, FileTextOutlined, InboxOutlined, InfoCircleOutlined, PartitionOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import WorkSectionHeading from '../WorkSectionHeading.jsx'
import {
  orderLineageStages,
  progressDelivery,
  progressMetricDetails,
} from '../../utils/businessProgress.mjs'
import { ProgressBatches } from './ProgressDetailRecords.jsx'
import { deliveryPercentText, ProgressBlocker } from './ProgressCompactContent.jsx'
import { DeliverySignal, Dwell } from './DeliverySignals.jsx'
import { lineageDocumentStatus, LineageExplorer, OrderLineageDocuments } from './OrderLineage.jsx'
import ProgressMetricHint from './ProgressMetricHint.jsx'

function canOpenMilestone(stage, access, sections) {
  if (!stage) return false
  if (stage.stage_key === 'production') {
    return stage.readable || Boolean((access.production && sections.production) || (access.wip && sections.batches))
  }
  if (stage.stage_key === 'quality_inbound') {
    return stage.readable || Boolean(access.wip && sections.batches)
  }
  return stage.readable
}

function milestoneBrief(stage, row, access) {
  const key = stage.stage_key
  if (key === 'sales_order') {
    return row.engineering_total ? `资料 ${row.engineering_ready}/${row.engineering_total}` : '资料待完善'
  }
  if (key === 'procurement') {
    if (!stage.readable) return '不在查看范围'
    if (stage.documents.length) return lineageDocumentStatus(stage.documents[0])
    return '暂无单据'
  }
  if (key === 'production') {
    if (!stage.readable && !access.production && !access.wip) return '不在查看范围'
    if (access.production && row.material_pending > 0) return `${row.material_pending} 项待领`
    if (access.wip && row.current_operation) return row.current_operation + (row.operation_count > 1 ? '等' : '')
    if (access.production && row.production_orders > 0) return `${row.production_orders} 张生产单`
    if (stage.documents.length) return lineageDocumentStatus(stage.documents[0])
    return '未关联'
  }
  if (key === 'quality_inbound') {
    if (!stage.readable && !access.wip) return '不在查看范围'
    if (access.wip && row.rejected_batches > 0) return `${row.rejected_batches} 批不合格`
    if (access.wip && row.waiting_batches > 0) return `${row.waiting_batches} 批待检`
    if (stage.documents.length) return lineageDocumentStatus(stage.documents[0])
    return '暂无记录'
  }
  if (key === 'shipment') {
    if (!row.delivery_known) return '关联待核对'
    const delivery = progressDelivery(row)
    if (row.ordered_quantity == null && Number.isSafeInteger(row.delivered_line_count)) {
      return `交齐 ${row.delivered_line_count}/${row.product_count}`
    }
    if (delivery.percent !== undefined) return `已出 ${deliveryPercentText(delivery.percent)}`
    return '待核对'
  }
  if (key === 'finance') {
    if (!stage.readable) return '不在查看范围'
    if (stage.documents.length) return lineageDocumentStatus(stage.documents[0])
    return '暂无单据'
  }
  return ''
}

const actualStates = { confirmed: '销售已确认', posted: '已过账达量', shipped: '已实发交齐', recorded: '已有开票与结清记录', unknown: '达成待核对' }

function milestoneProgress(stage, row) {
  if (stage.stage_key !== 'shipment' || !row.delivery_known) return undefined
  if (row.ordered_quantity == null && Number.isSafeInteger(row.delivered_line_count) && row.product_count > 0) {
    return Math.min(100, (row.delivered_line_count / row.product_count) * 100)
  }
  return progressDelivery(row).percent
}

function milestoneTone(stage, row, access) {
  if (stage.dwell_level === 'blocked' || stage.dwell_level === 'warning' ||
    (stage.stage_key === 'production' && access.production && row.material_pending > 0) ||
    (stage.stage_key === 'quality_inbound' && access.wip && (row.rejected_batches > 0 || row.waiting_batches > 0))) return 'is-attention'
  return ['posted', 'shipped', 'confirmed'].includes(stage.actual_state) ? 'is-complete' : ''
}

function defaultMilestoneKey(data, initialSection, selectedLineID) {
  const { row, access, sections, lineage } = data
  const { stages } = lineage
  const isAvailable = (key) => {
    const stage = stages.find((item) => item.stage_key === key)
    return Boolean(stage && canOpenMilestone(stage, access, sections))
  }
  if ((initialSection === 'lines' || selectedLineID) && isAvailable('shipment')) return 'shipment'
  if (lineage.nodes?.length && !initialSection) return 'all'
  if (row.blocked && access.tasks && row.attention_role) {
    const hasDocs = (key) => (stages.find((item) => item.stage_key === key)?.document_count || 0) > 0
    const roleMap = {
      purchase: 'procurement',
      engineering: 'sales_order',
      sales: 'sales_order',
      production: 'production',
      pmc: 'production',
      outsourcing: 'production',
      quality: 'quality_inbound',
      warehouse: row.material_pending > 0
        ? 'production'
        : hasDocs('shipment')
          ? 'shipment'
          : hasDocs('quality_inbound')
            ? 'quality_inbound'
            : 'production',
      finance: stages.some((item) => item.stage_key === 'finance') ? 'finance' : 'shipment',
    }
    const target = roleMap[row.attention_role]
    if (target && isAvailable(target)) return target
  }
  if (row.engineering_total > 0 && row.engineering_ready < row.engineering_total && isAvailable('sales_order')) {
    return 'sales_order'
  }
  if (access.wip && (row.rejected_batches > 0 || row.waiting_batches > 0) && isAvailable('quality_inbound')) {
    return 'quality_inbound'
  }
  if (
    (row.in_progress_batches > 0 || row.outsourced_batches > 0 || row.material_pending > 0 || row.production_orders > 0) &&
    isAvailable('production')
  ) {
    return 'production'
  }
  const latest = [...stages].reverse().find((stage) => stage.stage_key !== 'sales_order' && stage.document_count > 0 && isAvailable(stage.stage_key))
  return latest?.stage_key || stages[0]?.stage_key || 'sales_order'
}

export default function OrderInlineProgress({ data, attentionInList, renderRecords, initialSection, selectedLineID, mobile, adminProfile }) {
  const { row, access, sections, has_more: more, lineage } = data
  const { stages } = lineage
  const id = useId()
  const [selectedKey, setSelectedKey] = useState(() => defaultMilestoneKey(data, initialSection, selectedLineID))
  const totalDocs = stages.reduce((sum, stage) => sum + stage.document_count, 0)
  const activeStage = selectedKey === 'all'
    ? null
    : stages.find((stage) => stage.stage_key === selectedKey && canOpenMilestone(stage, access, sections)) || stages[0]
  const currentKey = selectedKey === 'all' ? 'all' : activeStage?.stage_key || 'sales_order'
  const engineeringMetric = progressMetricDetails(row, 'engineering', access)
  const materialMetric = progressMetricDetails(row, 'materials', access)
  const shipmentMetric = progressMetricDetails(row, 'shipment', access)

  const renderStageBody = () => {
    if (currentKey === 'all') {
      return (
        <LineageExplorer trace={lineage} deliveryKnown={row.delivery_known} mobile={mobile} adminProfile={adminProfile} />
      )
    }
    if (currentKey === 'sales_order') {
      return (
        <>
          <section className="work-section-card erp-order-milestone-section" data-progress-stage="engineering" aria-label="产品与工程资料">
            <WorkSectionHeading as="h4" icon={FileTextOutlined} title="产品与工程资料">
              {engineeringMetric && (
                <ProgressMetricHint row={row} metric={engineeringMetric}>
                  <InfoCircleOutlined /> {engineeringMetric.value}
                </ProgressMetricHint>
              )}
            </WorkSectionHeading>
            {renderRecords('lines', 'engineering')}
          </section>
          <OrderLineageDocuments
            trace={lineage}
            stages={[activeStage]}
            deliveryKnown={row.delivery_known}
            title="销售订单血缘"
          />
        </>
      )
    }
    if (currentKey === 'procurement') {
      return (
        <OrderLineageDocuments
          trace={lineage}
          stages={[activeStage]}
          deliveryKnown={row.delivery_known}
          title="用料送审与采购单据"
        />
      )
    }
    if (currentKey === 'production') {
      return (
        <>
          {access.production && sections.production && (
            <section className="work-section-card erp-order-milestone-section" data-progress-stage="production" aria-label="关联生产单">
              <WorkSectionHeading as="h4" icon={ApartmentOutlined} title="关联生产单" />
              {renderRecords('production')}
            </section>
          )}
          {access.wip && sections.batches && (
            <section className="work-section-card erp-order-milestone-section" aria-label="工序批次">
              <WorkSectionHeading as="h4" icon={PartitionOutlined} title="工序批次" />
              {renderRecords('batches')}
            </section>
          )}
          {access.production && sections.materials && (
            <section className="work-section-card erp-order-milestone-section" data-progress-stage="materials" aria-label="领料齐套明细">
              <WorkSectionHeading as="h4" icon={InboxOutlined} title="领料齐套明细">
                {materialMetric && (
                  <ProgressMetricHint row={row} metric={materialMetric}>
                    <InfoCircleOutlined /> 核对口径
                  </ProgressMetricHint>
                )}
              </WorkSectionHeading>
              {renderRecords('materials')}
            </section>
          )}
          {activeStage.readable && (
            <OrderLineageDocuments
              trace={lineage}
              stages={[activeStage]}
              deliveryKnown={row.delivery_known}
              title="生产与委外单据"
            />
          )}
        </>
      )
    }
    if (currentKey === 'quality_inbound') {
      return (
        <>
          {access.wip && sections.batches && (
            <section className="work-section-card erp-order-milestone-section" data-progress-stage="quality" aria-label="质检批次">
              <WorkSectionHeading as="h4" icon={SafetyCertificateOutlined} title="质检批次" />
              <ProgressBatches quality batches={sections.batches} hasMore={more.batches} />
            </section>
          )}
          {activeStage.readable && (
            <OrderLineageDocuments
              trace={lineage}
              stages={[activeStage]}
              deliveryKnown={row.delivery_known}
              title="质检与入仓单据"
            />
          )}
        </>
      )
    }
    if (currentKey === 'shipment') {
      return (
        <>
          <section className="work-section-card erp-order-milestone-section" data-progress-stage="shipment" aria-label="逐款交付核对">
            <WorkSectionHeading as="h4" icon={CarOutlined} title="逐款交付核对">
              {shipmentMetric && (
                <ProgressMetricHint row={row} metric={shipmentMetric}>
                  <InfoCircleOutlined /> {mobile ? shipmentMetric.value : '核对口径'}
                </ProgressMetricHint>
              )}
            </WorkSectionHeading>
            {renderRecords('lines', 'shipment')}
          </section>
          <OrderLineageDocuments
            trace={lineage}
            stages={[activeStage]}
            deliveryKnown={row.delivery_known}
            title="出货单血缘"
          />
        </>
      )
    }
    return (
      <OrderLineageDocuments
        trace={lineage}
        stages={[activeStage]}
        deliveryKnown={row.delivery_known}
        title="结算与回款单据"
      />
    )
  }

  return (
    <div className="erp-progress-overview erp-order-inline">
      <ProgressBlocker row={row} access={access} inList={attentionInList} />

      <DeliverySignal row={row} detail />
      <nav className="erp-order-milestone-nav" aria-label="订单履约里程碑轨道">
        <div className="erp-order-milestone-bar">
          <span className="erp-order-milestone-bar__meta">
            履约里程碑 · {stages.length} 阶段
            {!lineage.finance_visible && '（不含财务结算段）'}
          </span>
          <button
            type="button"
            id={`${id}-tab-all`}
            aria-pressed={currentKey === 'all'}
            aria-controls={`${id}-panel`}
            aria-label="全部单据"
            data-milestone-key="all"
            className={`erp-order-milestone-all${currentKey === 'all' ? ' is-active' : ''}`}
            onClick={() => setSelectedKey('all')}
          >
            <span>全部单据</span>
            <span className="erp-order-milestone-pill__count">{totalDocs}</span>
          </button>
        </div>
        <div role="group" aria-label="订单履约里程碑" className="erp-order-milestone-rail">
          {stages.map((stage, index) => {
            const { label } = orderLineageStages[stage.stage_key]
            const enabled = canOpenMilestone(stage, access, sections)
            const selected = currentKey === stage.stage_key
            const brief = milestoneBrief(stage, row, access)
            const tone = milestoneTone(stage, row, access)
            const percent = milestoneProgress(stage, row)
            return (
              <button
                key={stage.stage_key}
                type="button"
                id={`${id}-tab-${stage.stage_key}`}
                aria-pressed={selected}
                aria-controls={`${id}-panel`}
                aria-label={label}
                disabled={!enabled}
                data-milestone-key={stage.stage_key}
                className={`erp-order-milestone-pill${selected ? ' is-active' : ''}${tone ? ` ${tone}` : ''}`}
                onClick={() => setSelectedKey(stage.stage_key)}
              >
                <span className="erp-order-milestone-pill__top">
                  <span className="erp-order-milestone-pill__step">{index + 1}</span>
                  <strong>{label}</strong>
                  {stage.readable && <span className="erp-order-milestone-pill__count">{stage.document_count}</span>}
                  {index < stages.length - 1 && (
                    <ArrowRightOutlined className="erp-order-milestone-pill__flow" aria-hidden="true" />
                  )}
                </span>
                <span className="erp-order-milestone-pill__brief">{brief}</span>
                {stage.planned_date && <span>参考 {stage.planned_date}</span>}
                {stage.actual_state && <span>{actualStates[stage.actual_state]}</span>}
                <Dwell record={stage} />
                {percent !== undefined && (
                  <span
                    className="erp-order-milestone-pill__bar"
                    role="progressbar"
                    aria-label={`${label}进度`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                    aria-valuetext={`${label} ${brief}`}
                  >
                    <i style={{ width: `${percent}%` }} />
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </nav>

      <div
        id={`${id}-panel`}
        role="region"
        aria-labelledby={`${id}-tab-${currentKey}`}
        className="erp-order-milestone-panel"
        data-active-milestone={currentKey}
      >
        {renderStageBody()}
      </div>
    </div>
  )
}
