import { PermissionCode as P } from '../../common/consts/permissions.generated.mjs'
import { hasActionPermission } from './masterDataOrderView.mjs'
import {
  compareBOMUsage,
  sumBOMSourceNumbers,
  isBOMDecimalText,
} from './bomSourceValues.mjs'
import { bomLossRateToPercent } from './bomMaterialGroups.mjs'
import { numeric20Scale6AggregateUnits, normalizeNumeric20Scale6 } from './numeric20Scale6.mjs'
import { currentBusinessDate } from './businessDate.mjs'

export function isFutureCostMonth(month, now) {
  return month > currentBusinessDate(now).slice(0, 7)
}

export function canReviewCosts(profile) {
  return (
    [
      P.PRODUCTION_FACT_READ,
      P.WAREHOUSE_INVENTORY_READ,
      P.FINANCE_REPORT_READ,
      P.FIELD_PROCUREMENT_COMMERCIAL_READ,
      P.FIELD_SALES_COMMERCIAL_READ,
      P.FIELD_FINANCE_SETTLEMENT_READ,
      P.SALES_ORDER_READ,
      P.SALES_ORDER_ITEM_READ,
      P.SHIPMENT_READ,
      P.PURCHASE_RECEIPT_READ,
      P.PURCHASE_ORDER_READ,
      P.OUTSOURCING_ORDER_READ,
      P.OUTSOURCING_FACT_READ,
    ].every((key) => hasActionPermission(profile, key)) &&
    [P.PMC_PLAN_READ, P.PRODUCTION_WIP_READ].some((key) =>
      hasActionPermission(profile, key)
    )
  )
}

export function costInput(trial) {
  const input = {
    materials: {},
    allocation: {},
    notes: trial.materialNotes || {},
  }
  for (const name of ['labor', 'overhead', 'closing', 'plan']) {
    const key = name === 'closing' ? 'ending' : name
    input[name] = trial.amounts[key] || ''
    input[`${name}_source`] = trial.references[key] || ''
  }
  return input
}

// 已核对过的工单只覆盖本次实际修改的费用和来源，保留材料实耗与分摊。
export function updateCostTrial(previous, next) {
  if (!previous.costInput || previous === next) return next
  const before = costInput(previous)
  const after = costInput(next)
  const input = { ...previous.costInput }
  for (const key of Object.keys(after)) {
    if (typeof after[key] === 'string' && before[key] !== after[key]) input[key] = after[key]
  }
  return { ...next, costInput: input, savedResult: undefined }
}

export function costTrialReviewState({ latestRevision, costReceipt, sourceChanged }) {
  const newer = latestRevision > (costReceipt?.revision ?? 0)
  if (newer) {
    const next = `请先从「成本核对记录」带回第 ${latestRevision} 版`
    return { newer, hint: sourceChanged ? `来源已变化，${next}，再进入「用料核对」重核。` : `已有新版，${next}。` }
  }
  return { newer, hint: sourceChanged ? '来源已变化，请进入「用料核对」重新试算并保存新版。' : '' }
}

export function costStatus(record, { preview = false } = {}) {
  if (record.source_changed || record.problems.length || record.finished == null) return '待核'
  if (record.estimated) return '含暂估'
  return preview ? '试算结果' : '已核对'
}

// 试算返回当前版本但不含保存人和时间。只在同工单、同月、同版本引用已保存的凭据。
export function savedCostFields(record) {
  const { production_order_id, period, revision, actor, saved_at } = record
  return {
    costInput: record.input,
    costReceipt: { production_order_id, period, revision, actor, saved_at },
  }
}

export function matchingCostReceipt(record, receipt) {
  if (record.saved_at > 0) return record
  return receipt?.saved_at > 0 &&
    receipt.production_order_id === record.production_order_id &&
    receipt.period === record.period &&
    receipt.revision === record.revision ? receipt : null
}

export function versionImpact(data, from, to) {
  const groups = new Map()
  for (const part of data.lines) {
    if (
      ![from, to].includes(part.bom_header_id) ||
      !part.material_id ||
      !part.unit_id ||
      !isBOMDecimalText(part.quantity, { positive: true }) ||
      !isBOMDecimalText(part.loss_rate) ||
      !isBOMDecimalText(part.required, { positive: true })
    )
      { throw new Error('版本用料明细不完整') }
    const key = JSON.stringify([part.material_id, part.unit_id, part.position])
    if (!groups.has(key))
      { groups.set(key, {
        key,
        material: part.material,
        unit: part.unit,
        position: part.position,
        before: [],
        after: [],
      }) }
    const g = groups.get(key)
    if (part.bom_header_id === from) g.before.push(part)
    if (part.bom_header_id === to) g.after.push(part)
  }
  const describe = (parts) =>
    parts
      .map((p) =>
        JSON.stringify([p.quantity, bomLossRateToPercent(p.loss_rate), p.operation, p.hair_direction, p.piece_count, p.note])
      )
      .sort()
      .join('、')
  return [...groups.values()].map((g) => {
    const old = describe(g.before)
      const next = describe(g.after)
    const a = sumBOMSourceNumbers(g.before.map((p) => p.required))
    const b = sumBOMSourceNumbers(g.after.map((p) => p.required))
    const change = !old
      ? '新增'
      : !next
        ? '移除'
        : old !== next
          ? '变更'
          : '相同'
    const delta = compareBOMUsage(b, a)
    return {
      ...g,
      old,
      next,
      change,
      a,
      b,
      difference: delta ? delta.sign + delta.amount : `+${b}`,
    }
  })
}

// 后端金额按分核算，传输时可带六位小数。差额允许负值，缺值不补零。
function savedCents(value) {
  if (typeof value !== 'string') return null
  const negative = value.startsWith('-')
  const units = numeric20Scale6AggregateUnits(negative ? value.slice(1) : value)
  if (units === null) return null
  const cents = (BigInt(units) + 5000n) / 10000n
  return negative ? -cents : cents
}

// 正式核对允许不填计划成本，且前期冲减可使材料净额为负，不能套用手填校验。
function savedCostResult(record) {
  const status = costStatus(record)
  return {
    total: savedCents(record.total),
    ending: savedCents(record.input.closing),
    finished: savedCents(record.finished),
    variance: savedCents(record.variance),
    status,
    ready: status !== '待核',
    errors: status === '待核' ? { review: record.source_changed ? '来源已变化，请重新核对' : record.problems[0] || '完工成本待核' } : {},
  }
}

// API 已校验按游标倒序和续页前进，重叠的边界行和老版本都不重复计入。
export async function loadMonthlyReviews(month, list, signal) {
  const latest = new Map()
  let before
  while (!signal.aborted) {
    const rows = await list({ period: month, ...(before ? { before } : {}) }, { signal })
    for (const record of rows) {
      const previous = latest.get(record.production_order_id)
      if (!previous || record.revision > previous.costReceipt.revision) {
        latest.set(record.production_order_id, trialFromCost(record))
      }
    }
    if (rows.length < 25) break
    before = rows.at(-1).cursor
  }
  return [...latest.values()]
}

// 已保存版本以每行累计净入库核对计划，金额不能反推出生产进度。
function savedProductionProgress(record) {
  if (record.source_changed || record.problems.length || record.finished == null || !record.products.length) return ''
  let started = false
  let complete = true
  for (const product of record.products) {
    const plan = numeric20Scale6AggregateUnits(product.planned_quantity)
    const actual = numeric20Scale6AggregateUnits(product.quantity)
    if (plan == null || actual == null || BigInt(plan) <= 0n) return ''
    if (BigInt(actual) > 0n) started = true
    if (BigInt(actual) < BigInt(plan)) complete = false
  }
  if (!started) return 'not-completed'
  return complete ? 'completed' : 'partial'
}

// 用料金额已经扣减退仓，不能再扣一次。保留原始 input 供下一版核对。
export function trialFromCost(record) {
  const v = record.input
  const amounts = {
    opening: record.opening,
    issued: record.material ?? '',
    returned: record.material == null ? '' : '0',
    outsourced: record.outsourced,
    labor: v.labor,
    overhead: v.overhead,
    ending: v.closing,
    plan: v.plan,
  }
  for (const [key, value] of Object.entries(amounts)) {
    amounts[key] = normalizeNumeric20Scale6(value) || value
  }
  const savedResult = savedCostResult(record)
  const source = `${record.period} 工单核对第 ${record.revision} 版`
  return {
    id: record.production_order_id,
    orderNo: record.order_no,
    varianceReason: v.variance_reason,
    products: record.products,
    sourceChanged: Boolean(record.source_changed),
    product: record.products.map((p) => p.product).join('、'),
    savedResult,
    progress: savedProductionProgress(record),
    amounts,
    references: {
      opening: source,
      issued: `${source}（实耗净额）`,
      returned: '已含在实耗净额',
      outsourced: source,
      labor: v.labor_source,
      overhead: v.overhead_source,
      ending: v.closing_source,
      plan: v.plan_source,
    },
    materialNotes: v.notes || {},
    ...savedCostFields(record),
  }
}

// 仅汇总已保存最新版的累计快照。任何一行归属或核算待定时，整组毛利留空。
export function costMarginGroups(saved, byProduct) {
  const groups = new Map()
  for (const trial of saved) {
    for (const p of trial.products) {
      const product = [p.product, p.sku].filter(Boolean).join(' · ')
      const label = (byProduct ? product : p.sale) || '未关联'
      const key = byProduct && p.product_id ? JSON.stringify(['product', p.product_id, p.product_sku_id])
        : !byProduct && p.sale ? JSON.stringify(['order', p.sale]) : JSON.stringify(['line', trial.id, p.line])
      const group = groups.get(key) || { label, orders: new Set(), variance: new Set(), reasons: new Set(), cost: 0n, margin: 0n, revenue: 0n }
      groups.set(key, group)
      group.orders.add(trial.orderNo)
      if (!trial.sourceChanged && trial.savedResult.variance > 0n) {
        group.variance.add(`${trial.orderNo} · ${trial.varianceReason || '超计划原因待核'}`)
      }
      const margin = savedCents(p.margin)
      const cost = savedCents(p.shipped_cost)
      const revenue = savedCents(p.revenue)
      if (trial.sourceChanged) group.reasons.add('来源已变化')
      else if (!trial.savedResult.ready || trial.savedResult.status === '含暂估') group.reasons.add(trial.savedResult.status)
      else if (p.pending || margin == null || cost == null || revenue == null) group.reasons.add(p.pending || '待核出货或分配')
      else if (revenue - cost !== margin) group.reasons.add('历史分位差待核')
      else {
        group.cost += cost
        group.margin += margin
        group.revenue += revenue
      }
    }
  }
  return [...groups.values()].map((g) => g.reasons.size ? { ...g, cost: null, margin: null, revenue: null } : g)
}
