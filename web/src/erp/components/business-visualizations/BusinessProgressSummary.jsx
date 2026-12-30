import React, { useId } from 'react'
import { Button, Tag } from 'antd'
import { ArrowRightOutlined, BarChartOutlined, FlagOutlined } from '@ant-design/icons'
import WorkSectionHeading from '../WorkSectionHeading.jsx'
import { loadDocumentGalleryProducts } from '../../api/documentProductGalleryApi.mjs'
import {
  missingProgressDate,
  progressDelivery,
  progressIdentityPresentation,
  progressMetricDetails,
  progressStages,
  progressStatusLabel,
  progressTaskStatus,
} from '../../utils/businessProgress.mjs'
import {
  ProgressDelivery,
  ProgressOrderDelivery,
  ProgressProductIdentity,
} from './ProgressCompactContent.jsx'
import { getWorkflowTaskDisplayName } from '../../utils/processRuntimePresentation.mjs'
import { getWorkflowTaskOwnerRoleLabel } from '../../utils/workflowTaskBoard.mjs'
import ProgressMetricHint, { ProgressHint } from './ProgressMetricHint.jsx'
import './businessProgressSummary.css'

export function ProgressBadges({ row }) {
  return (
    <span className="erp-progress-badges">
      <Tag>{progressStatusLabel(row.status)}</Tag>
      {row.view === 'production' && row.unlinked && <Tag color="blue">独立备库</Tag>}
      {row.overdue && <Tag color="red">已逾期</Tag>}
      {row.due_soon && <Tag color="orange">7 天内到期</Tag>}
    </span>
  )
}

export function BusinessProgressHeader({ row, mobile = false, inStatistics = false }) {
  const identity = progressIdentityPresentation(row)
  return (
    <header className="erp-progress-detail-header" aria-label="单据摘要" data-statistics={inStatistics || undefined}>
      <div className="erp-progress-overview-identity">
        <div className="erp-progress-overview-product">
          <ProgressProductIdentity row={row} loadGalleryProducts={loadDocumentGalleryProducts}>
            {mobile ? (
              <span className="mobile-progress-product-info">
                <strong>{identity.product}</strong>
                <span>{identity.customer}</span>
              </span>
            ) : (
              <ProgressHint
                className="erp-progress-product-copy"
                label={`查看产品摘要：${identity.product}`}
                content={
                  <div className="erp-progress-attention-hint">
                    {identity.product}
                    <br />
                    {identity.customer}
                  </div>
                }
              >
                <strong>{identity.product}</strong>
                {!inStatistics && <span>{identity.customer}</span>}
              </ProgressHint>
            )}
          </ProgressProductIdentity>
        </div>
        <div className="erp-progress-header-meta">
          {!mobile && <ProgressBadges row={row} />}
          {!inStatistics && (
            <span className={row.overdue ? 'erp-progress-danger' : ''}>
              {row.view === 'production' ? '计划结束 ' : row.due_date ? '交期 ' : ''}
              {row.due_date || missingProgressDate(row.view)}
            </span>
          )}
        </div>
      </div>
      {!mobile && (
        <div className="erp-progress-detail-delivery" aria-label={row.view === 'orders' ? '交付进度' : '完工进度'}>
          {row.view === 'orders'
            ? <ProgressOrderDelivery row={row} remainingOnly={inStatistics} />
            : <ProgressDelivery row={row} showProgress />}
        </div>
      )}
    </header>
  )
}

function OrderConcerns({ access, tasks, onSelectSection }) {
  const pending = access.tasks ? tasks.filter((task) => progressTaskStatus(task).pending) : []
  return (
    <section className="erp-progress-concerns" aria-label="本单卡点">
      <WorkSectionHeading icon={FlagOutlined} title="当前关注">
        {pending.length > 0 && onSelectSection && (
          <Button type="link" size="small" onClick={() => onSelectSection('tasks')}>查看任务<ArrowRightOutlined /></Button>
        )}
      </WorkSectionHeading>
      {pending.length > 0 ? (
        <div className="erp-progress-concern-list">
          {pending.map((task) => {
            const { color, label } = progressTaskStatus(task)
            const title = getWorkflowTaskDisplayName({ task_name: task.label, task_group: task.task_group })
            return (
              <article className="erp-progress-concern-row" key={task.id}>
                <span className="erp-progress-concern-status">
                  <Tag color={color}>{label}</Tag>
                </span>
                <div className="erp-progress-concern-subject">
                  <strong>{title}</strong>
                  {task.note && <span>{task.note}</span>}
                </div>
                <div className="erp-progress-concern-owner">
                  {getWorkflowTaskOwnerRoleLabel({ owner_role_key: task.role })}
                  <span>{task.owner || '未分配办理人'}</span>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <p className="erp-progress-concern-empty">
          {access.tasks ? '暂无可见待处理任务' : '无任务查看权限'}
        </p>
      )}
    </section>
  )
}

function ProgressStages({ row, access, sections, onSelectSection, id }) {
  return (
    <section className="erp-progress-overview-stages" id={id} aria-label="阶段进度">
      <WorkSectionHeading icon={BarChartOutlined} title="阶段进度" />
      {progressStages(row, access).map((stage) => {
        const disabled =
          stage.disabled ||
          !onSelectSection ||
          (sections && !sections[stage.section])
        const metric = progressMetricDetails(row, stage.key, access)
        const content = (
          <>
            {stage.percent !== undefined && (
              <span
                className="erp-progress-overview-track"
                role="progressbar"
                aria-label={`${stage.label}进度`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(stage.percent)}
                aria-valuetext={metric.value}
              >
                <i style={{ width: `${stage.percent}%` }} />
              </span>
            )}
            <span className="erp-progress-overview-stage-text">
              {stage.text}
            </span>
            {stage.percent !== undefined && (
              <strong>{Math.round(stage.percent)}%</strong>
            )}
          </>
        )
        return (
          <div
            key={stage.key}
            data-progress-stage={stage.key}
            className={`erp-progress-overview-stage ${stage.tone || ''}`}
          >
            <span>{stage.label}</span>
            {metric ? (
              <ProgressMetricHint
                row={row}
                metric={metric}
                className="erp-progress-overview-stage-content"
              >
                {content}
              </ProgressMetricHint>
            ) : (
              <span className="erp-progress-overview-stage-content">
                {content}
              </span>
            )}
            <button
              type="button"
              className="erp-progress-stage-detail"
              disabled={disabled}
              aria-label={`查看${stage.label}明细`}
              onClick={() => onSelectSection(stage.section)}
            >
              <ArrowRightOutlined aria-hidden="true" />
            </button>
          </div>
        )
      })}
    </section>
  )
}

export default function BusinessProgressSummary({
  row,
  access,
  sections,
  onSelectSection,
  orderFocus,
}) {
  const stageID = useId()
  const delivery = progressDelivery(row)
  return (
    <div className={`erp-progress-overview${orderFocus ? ' erp-progress-overview--order' : ''}`}>
      {orderFocus?.tracking}
      {orderFocus && (
        <OrderConcerns access={access} tasks={sections.tasks || []} onSelectSection={onSelectSection} />
      )}
      {(!orderFocus || orderFocus.mobile) && (
        <dl className="erp-progress-overview-facts">
          <div>
            <dt>{delivery.label}</dt>
            <dd>{delivery.text}</dd>
          </div>
        </dl>
      )}
      <ProgressStages row={row} access={access} sections={sections} onSelectSection={onSelectSection} id={stageID} />
    </div>
  )
}
