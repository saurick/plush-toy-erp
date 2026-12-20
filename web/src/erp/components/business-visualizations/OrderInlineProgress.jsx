import React, { useId, useLayoutEffect, useRef, useState } from 'react'
import { Button, Tag } from 'antd'
import { BarChartOutlined, DownOutlined, InfoCircleOutlined, UpOutlined } from '@ant-design/icons'
import { ProductionWIPStatus } from '@/common/consts/statuses.generated.mjs'
import { progressMetricDetails, progressQuantity, progressStages, progressStatusLabel } from '../../utils/businessProgress.mjs'
import { OrderConcerns } from './BusinessProgressSummary.jsx'
import ProgressMetricHint from './ProgressMetricHint.jsx'

const labels = {
  engineering: '产品明细',
  materials: '领料明细',
  production: '生产单 · 工序批次',
  quality: '质检批次',
  shipment: '逐款交付',
}

function QualityBatches({ batches, hasMore, expanded, onToggle }) {
  // 订单进度只提供工序批次状态和返工备注，不能把其他状态当成合格结论。
  const rows = batches.filter(({ status }) =>
    status === ProductionWIPStatus.REJECTED || status === ProductionWIPStatus.WAITING_QUALITY)
  const preview = 3
  return (
    <>
      {rows.length ? (
        <table data-table-lines="appearance" className="erp-order-quality" aria-label="待检与不合格批次">
          <thead><tr><th>批次</th><th>工序</th><th>数量</th><th>质检状态</th></tr></thead>
          <tbody>
            {rows.slice(0, expanded ? rows.length : preview).map((record) => (
              <tr key={record.id}>
                <td>{record.number || '未提供批次号'}</td>
                <td>{record.label || '未提供工序'}</td>
                <td>{progressQuantity(record.quantity)} {record.unit}</td>
                <td>
                  <Tag color={record.status === ProductionWIPStatus.REJECTED ? 'red' : 'orange'}>{progressStatusLabel(record.status)}</Tag>
                  {record.note && <div>返工原因：{record.note}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="erp-progress-hint">当前明细中没有待检或不合格批次。</p>}
      {rows.length > preview && (
        <div className="erp-order-quality-more">
          <span>已显示 {expanded ? rows.length : preview} / {rows.length} 批</span>
          <Button size="small" type="link" aria-expanded={expanded} onClick={onToggle}>
            {expanded ? '收起' : '展开其余'} {rows.length - preview} 批
            {expanded ? <UpOutlined /> : <DownOutlined />}
          </Button>
        </div>
      )}
      {hasMore && <p className="erp-progress-hint">仅列出前 100 条工序批次中的待检和不合格记录。</p>}
    </>
  )
}

export default function OrderInlineProgress({ data, selection, activeTab, tracking, renderRecords, renderTasks, remember }) {
  const { row, access, sections, has_more: more } = data
  const id = useId()
  const taskRef = useRef(null)
  const stages = progressStages(row, access)
  const available = stages.filter((stage) => {
    if (stage.key === 'production') return (access.production && sections.production) || (access.wip && sections.batches)
    return !stage.disabled && sections[stage.section]
  }).map((stage) => stage.key)
  const [state, setState] = useState(() => {
    if (selection.inline) return selection.inline
    const initial = selection.section === 'lines' ? ['shipment']
      : !selection.section && access.wip && (row.rejected_batches || row.waiting_batches) ? ['quality'] : []
    return { open: initial, tasks: selection.section === 'tasks', batches: false }
  })
  const { open, tasks, batches } = state
  const allOpen = available.every((key) => open.includes(key))
  useLayoutEffect(() => remember({ inline: state }), [remember, state])
  const toggle = (key) => setState((current) => ({
    ...current,
    open: current.open.includes(key) ? current.open.filter((value) => value !== key) : [...current.open, key],
  }))
  const details = (key) => {
    if (key === 'quality') { return (
      <QualityBatches
        batches={sections.batches}
        hasMore={more.batches}
        expanded={batches}
        onToggle={() => setState({ ...state, batches: !batches })}
      />
    ) }
    if (key === 'production') { return (
      <>
        {access.production && sections.production && <><h4>生产单</h4>{renderRecords('production')}</>}
        {access.wip && sections.batches && <><h4>工序批次</h4>{renderRecords('batches')}</>}
      </>
    ) }
    return renderRecords(key === 'materials' ? 'materials' : 'lines', key)
  }
  return (
    <div className="erp-progress-overview erp-order-inline">
      <section className="erp-progress-overview-stages" aria-label="阶段进度" hidden={activeTab !== 'overview'}>
        <header className="erp-progress-concerns-heading">
          <h3><BarChartOutlined aria-hidden="true" /> 已展开 {available.filter((key) => open.includes(key)).length} / {available.length} 个阶段</h3>
          {available.length > 0 && (
            <Button type="link" size="small" onClick={() => setState({ ...state, open: allOpen ? [] : available })}>
              {allOpen ? '全部收起' : '全部展开'}
            </Button>
          )}
        </header>
        {stages.map((stage) => {
          const { key, label, percent } = stage
          const enabled = available.includes(key)
          const expanded = enabled && open.includes(key)
          const metric = progressMetricDetails(row, key, access)
          const panel = `${id}-${key}`
          const productionOnly = key === 'production' && access.production && !access.wip
          const caption = productionOnly ? '生产单' : labels[key]
          const value = productionOnly ? `${row.production_orders} 张单` : stage.text
          return (
            <div key={key} className={`erp-order-stage ${stage.tone || ''}`} data-progress-stage={key}>
              <div className="erp-order-stage-heading">
                <button
                  type="button"
                  className="erp-order-stage-toggle"
                  aria-label={`查看${label}明细`}
                  aria-expanded={expanded}
                  aria-controls={enabled ? panel : undefined}
                  disabled={!enabled}
                  onClick={() => toggle(key)}
                >
                  <strong>{label}</strong>
                  <span className="erp-order-stage-kind">{caption}</span>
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
                  <span className="erp-order-stage-value">{value}</span>
                  {enabled && (expanded ? <UpOutlined /> : <DownOutlined />)}
                </button>
                {metric && <ProgressMetricHint row={row} metric={metric}><InfoCircleOutlined /></ProgressMetricHint>}
              </div>
              {enabled && <div id={panel} hidden={!expanded} className="erp-order-stage-body">{expanded && details(key)}</div>}
            </div>
          )
        })}
      </section>
      <OrderConcerns
        access={access}
        tasks={sections.tasks || []}
        inline
        hidden={activeTab !== 'tasks'}
        expanded={tasks}
        onSelectSection={() => setState({ ...state, tasks: !tasks })}
      >
        {tasks && access.tasks && <div className="erp-order-task-list" ref={taskRef} role="region" aria-label="关联任务">{renderTasks(taskRef)}</div>}
      </OrderConcerns>
      {tracking}
    </div>
  )
}
