import { Typography } from 'antd'
import Empty from '@/common/components/empty/AppEmpty.jsx'

import { formatDevTimestamp, isDevTimestamp } from '../config/devTimestamp.mjs'
import {
  formatDeliveryDuration,
} from '../config/devDelivery.mjs'

const { Text } = Typography

function formatClockTimestamp(value) {
  const timestamp = Date.parse(value || '')
  if (!Number.isFinite(timestamp)) return '时间未证明'
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(timestamp))
}

function hasTimestampRange(startedAt, finishedAt) {
  return isDevTimestamp(startedAt) && isDevTimestamp(finishedAt)
}

function formatTimestampRange(startedAt, finishedAt, { compact = false } = {}) {
  if (!hasTimestampRange(startedAt, finishedAt)) return '运行时间未证明'
  if (compact) {
    return `${formatClockTimestamp(startedAt)}–${formatClockTimestamp(finishedAt)}`
  }
  return `${formatDevTimestamp(startedAt)}–${formatDevTimestamp(finishedAt)}`
}

export function DevTimingBars({
  stages = [],
  totalDurationMs = 0,
  limit = 8,
  showTimeRange = false,
  presentStage,
}) {
  const visibleStages = stages.slice(0, limit)
  if (visibleStages.length === 0) {
    return (
      <Empty description="暂无环节耗时" />
    )
  }
  const denominator = Math.max(
    totalDurationMs,
    ...visibleStages.map((stage) => stage.durationMs),
    1
  )
  return (
    <ol className="erp-dev-timing-bars">
      {visibleStages.map((stage) => {
        const stagePresentation = presentStage(stage.name || stage.label)
        const groupPresentation = stage.group ? presentStage(stage.group) : null
        const percentage = Math.min(
          100,
          Math.max(2, Math.round((stage.durationMs / denominator) * 100))
        )
        const timingTitle = hasTimestampRange(stage.startedAt, stage.finishedAt)
          ? `；运行时间：${formatTimestampRange(stage.startedAt, stage.finishedAt)}`
          : ''
        return (
          <li key={stage.id} className="erp-dev-timing-bars__item">
            <div className="erp-dev-timing-bars__label">
              <span
                title={
                  groupPresentation
                    ? `${stagePresentation.title}；所属任务：${groupPresentation.title}${timingTitle}`
                    : `${stagePresentation.title}${timingTitle}`
                }
              >
                <Text strong>{stagePresentation.label}</Text>
                {groupPresentation ? (
                  <Text type="secondary"> · {groupPresentation.label}</Text>
                ) : null}
              </span>
              <span className="erp-dev-timing-bars__meta">
                {showTimeRange ? (
                  <Text type="secondary">
                    {formatTimestampRange(stage.startedAt, stage.finishedAt, {
                      compact: true,
                    })}
                  </Text>
                ) : null}
                <Text>{formatDeliveryDuration(stage.durationMs)}</Text>
              </span>
            </div>
            <div
              className="erp-dev-timing-bars__track"
              role="progressbar"
              aria-label={`${stagePresentation.label}耗时占比`}
              aria-valuemin={0}
              aria-valuemax={denominator}
              aria-valuenow={stage.durationMs}
            >
              <span
                className={`erp-dev-timing-bars__fill erp-dev-timing-bars__fill--${stage.conclusion === 'failure' || stage.status === 'failed' ? 'failed' : 'normal'}`}
                style={{ width: `${String(percentage)}%` }}
              />
            </div>
          </li>
        )
      })}
    </ol>
  )
}
