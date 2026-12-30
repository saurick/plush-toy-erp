import { ProductionWIPStatus } from '../../common/consts/statuses.generated.mjs'
import { numeric20Scale6AggregateUnits, numeric20Scale6TextFromUnits } from './numeric20Scale6.mjs'
import { formatBusinessDate } from './businessDate.mjs'
import { progressStatusLabel } from './businessProgress.mjs'

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/u
const DAY_MS = 86400000

const STATUS_META = Object.freeze({
  [ProductionWIPStatus.ACCEPTED]: { key: 'accepted', label: '已验收', rank: 5 },
  [ProductionWIPStatus.IN_PROGRESS]: { key: 'in_progress', label: '生产中', rank: 2 },
  [ProductionWIPStatus.OUTSOURCED]: { key: 'outsourced', label: '委外中', rank: 2 },
  [ProductionWIPStatus.WAITING_QUALITY]: { key: 'waiting_quality', label: '待检', rank: 1 },
  [ProductionWIPStatus.REJECTED]: { key: 'rejected', label: '不合格', rank: 0 },
  [ProductionWIPStatus.PLANNED]: { key: 'planned', label: '待开工', rank: 3 },
})

function parseDayUTC(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return null
  const ms = Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(ms) ? Math.round(ms / DAY_MS) : null
}

function formatShortDay(dayIndex) {
  const date = new Date(dayIndex * DAY_MS)
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${month}-${day}`
}

export function batchStatusMeta(status) {
  return STATUS_META[status] || { key: 'other', label: progressStatusLabel(status), rank: 4 }
}

/**
 * 按工序顺序聚合本工单的在制与委外批次，用于工序 WIP 阶段流转轨。
 */
export function buildProductionStageTrack(batches = []) {
  const map = new Map()
  for (const batch of batches) {
    const name = String(batch.label || '').trim() || '未标注工序'
    const stepNo = Number.isSafeInteger(batch.step_no) && batch.step_no > 0 ? batch.step_no : null
    const key = stepNo ? `${stepNo}:${name}` : name
    if (!map.has(key)) {
      map.set(key, {
        key,
        name,
        stepNo,
        minBatchID: Number.isSafeInteger(batch.id) ? batch.id : Number.MAX_SAFE_INTEGER,
        batches: [],
        unit: batch.unit || '',
        mixedUnits: false,
        totalUnits: 0n,
        acceptedUnits: 0n,
        counts: {
          accepted: 0,
          in_progress: 0,
          outsourced: 0,
          waiting_quality: 0,
          rejected: 0,
          planned: 0,
        },
      })
    }
    const stage = map.get(key)
    stage.batches.push(batch)
    if (batch.dwell_hours != null && (!stage.oldest || stage.oldest.dwell_hours < batch.dwell_hours)) stage.oldest = batch
    if (Number.isSafeInteger(batch.id) && batch.id < stage.minBatchID) {
      stage.minBatchID = batch.id
    }
    if (stage.unit && batch.unit && stage.unit !== batch.unit) {
      stage.mixedUnits = true
    } else if (!stage.unit && batch.unit) {
      stage.unit = batch.unit
    }
    const units = numeric20Scale6AggregateUnits(String(batch.quantity ?? ''))
    if (units !== null && !stage.mixedUnits) {
      const scaled = BigInt(units)
      stage.totalUnits += scaled
      if (batch.status === ProductionWIPStatus.ACCEPTED) {
        stage.acceptedUnits += scaled
      }
    }
    const meta = batchStatusMeta(batch.status)
    if (Object.hasOwn(stage.counts, meta.key)) {
      stage.counts[meta.key] += 1
    }
  }

  return [...map.values()]
    .sort((a, b) => {
      if (a.stepNo !== null && b.stepNo !== null && a.stepNo !== b.stepNo) {
        return a.stepNo - b.stepNo
      }
      if (a.stepNo !== null && b.stepNo === null) return -1
      if (a.stepNo === null && b.stepNo !== null) return 1
      return a.minBatchID - b.minBatchID
    })
    .map((stage, index) => {
      const totalCount = stage.batches.length
      const hasRejected = stage.counts.rejected > 0
      const hasWaiting = stage.counts.waiting_quality > 0
      const hasOutsourced = stage.counts.outsourced > 0
      const allAccepted = totalCount > 0 && stage.counts.accepted === totalCount
      const hasUnitRatio = !stage.mixedUnits && stage.totalUnits > 0n
      const percent = hasUnitRatio
        ? Math.min(100, Math.round(Number((stage.acceptedUnits * 1000n) / stage.totalUnits) / 10))
        : totalCount > 0
          ? Math.round((stage.counts.accepted / totalCount) * 100)
          : 0
      const tone = hasRejected
        ? 'danger'
        : hasWaiting
          ? 'warning'
          : allAccepted
            ? 'complete'
            : hasOutsourced
              ? 'outsourced'
              : 'active'
      return {
        key: stage.key,
        index: index + 1,
        stepNo: stage.stepNo,
        name: stage.name,
        batchCount: totalCount,
        oldest: stage.oldest,
        counts: stage.counts,
        hasOutsourced,
        hasRejected,
        hasWaiting,
        allAccepted,
        tone,
        percent,
        unit: stage.mixedUnits ? '' : stage.unit,
        totalQuantityText: stage.mixedUnits
          ? '多单位'
          : `${numeric20Scale6TextFromUnits(stage.totalUnits.toString())}${stage.unit ? ` ${stage.unit}` : ''}`,
        acceptedQuantityText: stage.mixedUnits
          ? ''
          : `${numeric20Scale6TextFromUnits(stage.acceptedUnits.toString())}${stage.unit ? ` ${stage.unit}` : ''}`,
      }
    })
}

const clock = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit',
})

function operationTime(value) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return null
  const date = new Date(value)
  const day = formatBusinessDate(date)
  const time = clock.format(date)
  const [hour, minute, second] = time.split(':').map(Number)
  const fraction = date.getMilliseconds() ? `.${String(date.getMilliseconds()).padStart(3, '0')}` : ''
  return {
    position: parseDayUTC(day) + ((hour * 3600 + minute * 60 + second) * 1000 + date.getMilliseconds()) / DAY_MS,
    label: `${day} ${time}${fraction}`,
  }
}

// 同日按实际时段展开。极短批次相对首个时刻读数，避免把日期和长时间戳塞进每条刻度。
function batchAxis(min, max, precise, dueDay) {
  const origin = Math.round(min * DAY_MS)
  const elapsed = Math.round(max * DAY_MS) - origin
  const dayLabel = new Date(origin).toISOString().slice(0, 10)
  if (precise && elapsed > 0) {
    const relative = elapsed < 60000
    // 相对刻度取易读的整值。绝对时刻只标首、中、末，末端精确止于实际时间。
    const step = relative
      ? [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 15000]
          .find((ms) => ms * 4 >= elapsed)
      : elapsed / 2
    const count = Math.ceil(elapsed / step)
    const caption = relative
      ? `${dayLabel} ${new Date(origin).toISOString().slice(11, 23)} 起 · ${elapsed < 1000 ? '毫秒' : '秒'}`
      : dayLabel
    const ticks = Array.from({ length: count + 1 }, (_, index) => {
      const ms = index * step
      const label = relative ? String(elapsed < 1000 ? ms : ms / 1000)
        : new Date(origin + ms).toISOString().slice(11, 19)
      return { key: ms, label, percent: index * 100 / count }
    })
    return { ticks, caption, toPercent: (day) => (Math.round(day * DAY_MS) - origin) * 100 / (count * step) }
  }
  let first = Math.floor(min)
  let last = Math.ceil(max)
  if (!precise && dueDay !== null && dueDay >= first - 14 && dueDay <= last + 30) {
    first = Math.min(first, dueDay)
    last = Math.max(last, dueDay)
  }
  if (precise || first === last) {
    const label = precise ? new Date(origin).toISOString().slice(11, 23) : formatShortDay(first)
    return { ticks: [{ key: first, day: first, percent: 50, label }], caption: dayLabel, toPercent: () => 50 }
  }
  const span = last - first
  const count = span < 8 ? Math.min(3, span) : 4
  const toPercent = (day) => (day - first) * 100 / span
  const ticks = Array.from({ length: count + 1 }, (_, index) => {
    const day = first + Math.round(span * index / count)
    return { key: day, day, label: formatShortDay(day), percent: toPercent(day) }
  })
  return { ticks, caption: '', toPercent }
}

// 完工和验收独立记录。只有在制和委外的开放区间可使用最近活动日。
export function buildProductionBatchTimeline(batches = [], dueDate = '') {
  const dueDay = parseDayUTC(dueDate)
  const parsed = batches.map((batch) => {
    const start = operationTime(batch.started_at)
    const end = operationTime(batch.completed_at)
    const active = !end && [ProductionWIPStatus.IN_PROGRESS, ProductionWIPStatus.OUTSOURCED].includes(batch.status)
    const startDay = start?.position ?? parseDayUTC(batch.start_date)
    const activity = parseDayUTC(batch.date)
    const endDay = end?.position ?? (active && activity !== null && (startDay === null || activity >= startDay) ? activity : null)
    const startText = start ? `开工 ${start.label}` : startDay !== null ? `创建 ${batch.start_date}` : ''
    const endText = end ? `完工 ${end.label}` : (active || startDay === null) && activity !== null ? `更新 ${batch.date}` : ''
    const timing = end ? '已完工' : active ? '进行中' : batch.status === ProductionWIPStatus.PLANNED ? '待开工' : '完工时间未记录'
    const timeDetail = [startText, endText].filter(Boolean).join(' · ') || '日期未记录'
    const meta = batchStatusMeta(batch.status)
    const hasRange = startDay !== null && endDay !== null && startDay < endDay
    const pointDay = endDay ?? startDay ?? activity
    const isOverdue = Boolean(
      dueDay !== null &&
      pointDay !== null &&
      Math.floor(pointDay) > dueDay &&
      batch.status !== ProductionWIPStatus.ACCEPTED
    )
    return {
      batch,
      meta,
      startDay,
      endDay,
      pointDay,
      hasRange,
      isOverdue,
      timing,
      timeDetail,
      completed: Boolean(end),
      actualStart: Boolean(start),
      startLabel: start?.label,
      endLabel: end?.label,
    }
  })

  const dayPoints = []
  for (const item of parsed) {
    if (item.startDay !== null) dayPoints.push(item.startDay)
    if (item.pointDay !== null) dayPoints.push(item.pointDay)
  }
  const hasCalendar = dayPoints.length > 0
  const min = hasCalendar ? Math.min(...dayPoints) : 0
  const max = hasCalendar ? Math.max(...dayPoints) : 0
  // 只有实际时刻能支撑日内刻度。计划日期与更新日没有时分，不把它们当成零点的生产事件。
  const precise = hasCalendar && Math.floor(min) === Math.floor(max) &&
    parsed.every((item) => item.pointDay === null ||
      ((item.startDay === null || item.actualStart) && (item.endDay === null || item.completed) &&
        (item.actualStart || item.completed)))
  const { ticks, toPercent, caption } = batchAxis(min, max, precise, dueDay)
  const dueMarker = hasCalendar && dueDay !== null ? {
    date: dueDate,
    percent: precise || dueDay < ticks[0].day || dueDay > ticks.at(-1).day
      ? null : toPercent(dueDay),
  } : null

  const sorted = [...parsed].sort((a, b) => {
    const stepA = Number.isSafeInteger(a.batch.step_no) && a.batch.step_no > 0 ? a.batch.step_no : 9999
    const stepB = Number.isSafeInteger(b.batch.step_no) && b.batch.step_no > 0 ? b.batch.step_no : 9999
    if (stepA !== stepB) return stepA - stepB
    const dayA = a.startDay ?? a.pointDay ?? 0
    const dayB = b.startDay ?? b.pointDay ?? 0
    if (dayA !== dayB) return dayA - dayB
    return a.batch.id - b.batch.id
  })

  const compact = (label, day) => label ? label.slice(precise ? 11 : 5) : formatShortDay(day)
  const rows = sorted.map((item) => {
    let startPercent = null
    let widthPercent = null
    let pointPercent = null
    let dateCopy = '日期未记录'
    if (hasCalendar && item.hasRange) {
      startPercent = toPercent(item.startDay)
      const endPercent = toPercent(item.endDay)
      widthPercent = endPercent - startPercent
      dateCopy = `${item.actualStart ? '开工' : '创建'} ${compact(item.startLabel, item.startDay)} → ${item.completed ? '完工' : '更新'} ${compact(item.endLabel, item.endDay)}`
    } else if (hasCalendar && item.pointDay !== null) {
      pointPercent = toPercent(item.pointDay)
      const label = item.completed ? '完工' : item.endDay !== null || item.startDay === null ? '更新' : item.actualStart ? '开工' : '创建'
      dateCopy = `${label} ${compact(item.endLabel || item.startLabel, item.pointDay)}`
      if (item.actualStart && item.completed && item.startDay === item.endDay) {
        dateCopy = `开工与完工 ${compact(item.endLabel, item.pointDay)}`
      }
    }
    return {
      ...item,
      startPercent,
      widthPercent,
      pointPercent,
      dateCopy,
    }
  })

  return {
    hasCalendar,
    hasAnyRange: rows.some((item) => item.hasRange),
    ticks: hasCalendar ? ticks : [],
    caption: hasCalendar ? caption : '',
    dueMarker,
    rows,
  }
}
