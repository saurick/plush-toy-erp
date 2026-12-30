import React, { useMemo, useState } from 'react'
import { Tag } from 'antd'
import {
  ArrowRightOutlined,
  ClockCircleOutlined,
  InboxOutlined,
  ProfileOutlined,
  ScheduleOutlined,
  SwapOutlined,
} from '@ant-design/icons'
import WorkSectionHeading from '../WorkSectionHeading.jsx'
import { ProductionWIPStatus } from '@/common/consts/statuses.generated.mjs'
import {
  progressQuantity,
} from '../../utils/businessProgress.mjs'
import {
  buildProductionBatchTimeline,
  buildProductionStageTrack,
} from '../../utils/productionProgressViz.mjs'
import { BusinessCopyField } from '../business-list/BusinessCopyButton.jsx'
import { ProgressBlocker } from './ProgressCompactContent.jsx'
import { Dwell, OutsourcingFlows } from './DeliverySignals.jsx'
import './productionInlineProgress.css'

function stageCountPills(stage) {
  const pills = []
  if (stage.counts.rejected > 0) pills.push({ key: 'rejected', text: `不合格 ${stage.counts.rejected}` })
  if (stage.counts.waiting_quality > 0) pills.push({ key: 'waiting_quality', text: `待检 ${stage.counts.waiting_quality}` })
  if (stage.counts.outsourced > 0) pills.push({ key: 'outsourced', text: `委外 ${stage.counts.outsourced}` })
  if (stage.counts.in_progress > 0) pills.push({ key: 'in_progress', text: `在制 ${stage.counts.in_progress}` })
  if (stage.counts.planned > 0) pills.push({ key: 'planned', text: `待开 ${stage.counts.planned}` })
  if (stage.counts.accepted > 0) pills.push({ key: 'accepted', text: `已验收 ${stage.counts.accepted}` })
  return pills
}

export default function ProductionInlineProgress({ data, attentionInList, renderRecords }) {
  const { row, access, sections, has_more: more } = data
  const batches = useMemo(() => (Array.isArray(sections.batches) ? sections.batches : []), [sections.batches])
  const stages = useMemo(() => buildProductionStageTrack(batches), [batches])
  const [selectedStageKey, setSelectedStageKey] = useState('')
  const [selectedBatchID, setSelectedBatchID] = useState(null)

  const activeStage = stages.find((stage) => stage.key === selectedStageKey) || null
  const filteredBatches = useMemo(() => {
    if (!activeStage) return batches
    return batches.filter((batch) => {
      const name = String(batch.label || '').trim() || '未标注工序'
      const stepNo = Number.isSafeInteger(batch.step_no) && batch.step_no > 0 ? batch.step_no : null
      const key = stepNo ? `${stepNo}:${name}` : name
      return key === activeStage.key
    })
  }, [activeStage, batches])

  const timeline = useMemo(
    () => buildProductionBatchTimeline(filteredBatches, row.due_date),
    [filteredBatches, row.due_date]
  )

  return (
    <div className="erp-progress-overview erp-production-inline">
      <ProgressBlocker row={row} access={access} inList={attentionInList} />

      {access.wip && <OutsourcingFlows rows={data.outsourcing} />}
      {access.wip && !batches.length && (
        <p className="erp-prod-viz-empty">暂无工序批次，形成批次后可查看工序验收进度和加工时间。</p>
      )}
      {access.wip && batches.length > 0 && (
        <>
          <section className="work-section-card erp-prod-viz-card" aria-label="工序 WIP 阶段流转轨">
            <WorkSectionHeading as="h4" icon={ScheduleOutlined} title="工序验收进度">
              <span className="erp-prod-viz-card__meta">
                {stages.length} 道工序 · {batches.length} 个批次
              </span>
              <button
                type="button"
                className={`erp-prod-stage-reset${!activeStage ? ' is-active' : ''}`}
                aria-pressed={!activeStage}
                onClick={() => {
                  setSelectedStageKey('')
                  setSelectedBatchID(null)
                }}
              >
                全部工序
              </button>
            </WorkSectionHeading>

            <div className="erp-prod-stage-track" role="group" aria-label="按工序筛选批次">
              {stages.map((stage, index) => {
                const selected = activeStage?.key === stage.key
                const pills = stageCountPills(stage)
                return (
                  <React.Fragment key={stage.key}>
                    <button
                      type="button"
                      data-prod-stage-key={stage.key}
                      aria-pressed={selected}
                      className={`erp-prod-stage-node is-${stage.tone}${selected ? ' is-selected' : ''}`}
                      onClick={() => {
                        setSelectedStageKey(selected ? '' : stage.key)
                        setSelectedBatchID(null)
                      }}
                    >
                      <span className="erp-prod-stage-node__top">
                        <span className="erp-prod-stage-node__index">{stage.index}</span>
                        <strong>{stage.name}</strong>
                        {stage.hasOutsourced && (
                          <span className="erp-prod-stage-node__outsource">
                            <SwapOutlined aria-hidden="true" />
                            委外
                          </span>
                        )}
                      </span>
                      <span className="erp-prod-stage-node__meta">
                        <span>{stage.batchCount} 批 · {stage.totalQuantityText}</span>
                        <b>{stage.percent}%</b>
                        {stage.oldest && <Dwell record={stage.oldest} />}
                      </span>
                      <span
                        className="erp-prod-stage-node__bar"
                        role="progressbar"
                        aria-label={`${stage.name}已验收占比`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={stage.percent}
                        aria-valuetext={`${stage.name} ${stage.percent}%，共 ${stage.batchCount} 批`}
                      >
                        <i style={{ width: `${stage.percent}%` }} />
                      </span>
                      <span className="erp-prod-stage-node__pills">
                        {pills.map((pill) => (
                          <span key={pill.key} className={`erp-prod-wip-pill is-${pill.key}`}>
                            {pill.text}
                          </span>
                        ))}
                      </span>
                    </button>
                    {index < stages.length - 1 && (
                      <span className="erp-prod-stage-arrow" aria-hidden="true">
                        <ArrowRightOutlined />
                      </span>
                    )}
                  </React.Fragment>
                )
              })}
            </div>
          </section>

          <section className="work-section-card erp-prod-viz-card" aria-label="批次并行加工与时间分布">
            <WorkSectionHeading as="h4" icon={ClockCircleOutlined} title={activeStage ? `批次加工时间 · ${activeStage.name}` : '批次加工时间'}>
              <span className="erp-prod-viz-card__meta">
                {[timeline.caption, '北京时间', '点选时间条查看明细'].filter(Boolean).join(' · ')}
              </span>
              {timeline.dueMarker && (
                <span className="erp-prod-legend-item">
                  {timeline.dueMarker.percent !== null && <i className="erp-prod-legend-line" aria-hidden="true" />}
                  计划结束 {timeline.dueMarker.date}
                </span>
              )}
            </WorkSectionHeading>

            <div className="erp-prod-gantt" data-gantt-mode={timeline.hasAnyRange ? 'range' : 'point'}>
              {timeline.hasCalendar && (
                <div className="erp-prod-gantt__header">
                  <span className="erp-prod-gantt__col-label">批次与工序</span>
                  <div className="erp-prod-gantt__axis" aria-hidden="true">
                    {timeline.ticks.map((tick) => (
                      <span
                        key={tick.key}
                        className="erp-prod-gantt__tick"
                        style={{ left: `${tick.percent}%` }}
                      >
                        {tick.label}
                      </span>
                    ))}
                  </div>
                  <span className="erp-prod-gantt__col-status">状态与数量</span>
                </div>
              )}

              <div className="erp-prod-gantt__body">
                {timeline.rows.map((item) => {
                  const { batch, meta } = item
                  const selected = selectedBatchID === batch.id
                  return (
                    <div
                      key={batch.id}
                      data-prod-batch-id={batch.id}
                      className={`erp-prod-gantt__row${selected ? ' is-selected' : ''}${item.isOverdue ? ' is-overdue' : ''}`}
                    >
                      <div className="erp-prod-gantt__identity">
                        <span className="erp-prod-gantt__process">
                          {batch.label || '未标注工序'}
                          {batch.status === ProductionWIPStatus.OUTSOURCED && (
                            <Tag color="purple" className="erp-prod-gantt__mini-tag">委外</Tag>
                          )}
                        </span>
                        <div className="erp-prod-gantt__batch-no">
                          <BusinessCopyField label="工序批次" value={batch.number}>
                            {batch.number || '未提供批次号'}
                          </BusinessCopyField>
                        </div>
                      </div>

                      <button
                        type="button"
                        className="erp-prod-gantt__lane"
                        aria-pressed={selected}
                        aria-label={[batch.number, batch.label, meta.label, item.timing !== meta.label && item.timing, item.timeDetail].filter(Boolean).join(' · ')}
                        onClick={() => setSelectedBatchID(selected ? null : batch.id)}
                      >
                        <span className="erp-prod-gantt__track">
                          {timeline.hasCalendar && timeline.ticks.map((tick) => (
                            <i
                              key={tick.key}
                              className="erp-prod-gantt__gridline"
                              style={{ left: `${tick.percent}%` }}
                              aria-hidden="true"
                            />
                          ))}
                          {timeline.dueMarker?.percent != null && (
                            <i
                              className="erp-prod-gantt__due-line"
                              style={{ left: `${timeline.dueMarker.percent}%` }}
                              title={`计划结束 ${timeline.dueMarker.date}`}
                              aria-hidden="true"
                            />
                          )}
                          {item.hasRange ? (
                            <span
                              className={`erp-prod-gantt__bar is-${meta.key}`}
                              style={{
                                left: `${item.startPercent}%`,
                                width: `${item.widthPercent}%`,
                              }}
                              title={`${batch.number}：${item.timeDetail}`}
                            />
                          ) : item.pointPercent !== null ? (
                            <span
                              className={`erp-prod-gantt__point is-${meta.key}`}
                              style={{ left: `${item.pointPercent}%` }}
                              title={item.timeDetail}
                            />
                          ) : null}
                        </span>
                        <span className="erp-prod-gantt__time">{item.dateCopy}</span>
                      </button>

                      <div className="erp-prod-gantt__status">
                        <span className={`erp-prod-wip-pill is-${meta.key}`}>
                          {meta.label}
                        </span>
                        <Dwell record={batch} />
                        {item.timing !== meta.label && <span>{item.timing}</span>}
                        <strong>{progressQuantity(batch.quantity)} {batch.unit}</strong>
                      </div>

                      {selected && (
                        <div className="erp-prod-gantt__focus" role="status">
                          <span>时间：{item.timeDetail}</span>
                          {batch.note && <span>返工说明：{batch.note}</span>}
                        </div>
                      )}
                      {batch.note && !selected && (
                        <div className="erp-prod-gantt__note">
                          返工说明：{batch.note}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
            {more.batches && <p className="erp-progress-hint">已展示前 100 条工序批次。</p>}
          </section>
        </>
      )}

      {access.production && sections.materials && (
        <section className="work-section-card erp-order-milestone-section" data-progress-stage="materials" aria-label="领料齐套明细">
          <WorkSectionHeading as="h4" icon={InboxOutlined} title="领料齐套核对" />
          {renderRecords('materials')}
        </section>
      )}

      <section className="work-section-card erp-order-milestone-section" data-progress-stage="lines" aria-label="本单产品明细">
        <WorkSectionHeading as="h4" icon={ProfileOutlined} title={<>本单产品明细（{sections.lines?.length || 0} 项）</>}>
          {row.unlinked && <Tag color="blue">独立备库</Tag>}
        </WorkSectionHeading>
        {renderRecords('lines')}
      </section>
    </div>
  )
}
