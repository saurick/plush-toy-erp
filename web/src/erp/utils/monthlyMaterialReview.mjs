import {
  positiveSafeInteger,
  PRODUCTION_MATERIAL_REQUIREMENTS_STATE,
  validateProductionOrderAggregate,
} from './productionOrderModel.mjs'
import {
  compareBOMUsage,
  sumBOMSourceNumbers,
  multiplyBOMNumbers,
  isBOMDecimalText,
} from './bomSourceValues.mjs'
import { groupBOMMaterials } from './bomMaterialGroups.mjs'
import { numeric20Scale6Units } from './numeric20Scale6.mjs'

function invalid() {
  throw Object.assign(new Error('工单用料核对数据不完整，请刷新后重试'), {
    isInvalidResponse: true,
  })
}

function units(text) {
  const value = typeof text === 'string' ? numeric20Scale6Units(text) : null
  if (value == null) invalid()
  return BigInt(value)
}

export function validateMonthlyMaterialReview(data, id) {
  const aggregate = validateProductionOrderAggregate(data, { id })
  const reviews = data.material_review
  if (!Array.isArray(reviews)) invalid()
  if (
    aggregate.materialRequirementsState !==
    PRODUCTION_MATERIAL_REQUIREMENTS_STATE.READY
  ) {
    if (reviews.length) invalid()
    return { ...aggregate, materials: [] }
  }
  const byRequirement = new Map(
    reviews.map((row) => [row?.requirement_id, row])
  )
  if (
    reviews.length !== aggregate.materialRequirements.length ||
    byRequirement.size !== reviews.length
  ) {
    invalid()
  }
  const byItem = new Map(aggregate.items.map((item) => [item.id, []]))
  if (byItem.size !== aggregate.items.length) invalid()
  for (const r of aggregate.materialRequirements) {
    const review = byRequirement.get(r.id)
    if (!review || !Array.isArray(review.entries)) invalid()
    const net = units(review.net_quantity)
    if (net + units(review.returned_quantity) !== units(r.issued_quantity)) {
      invalid()
    }
    if (review.difference !== null) {
      const value = review.difference
      if (typeof value !== 'string') invalid()
      const signed = value.startsWith('-')
        ? -units(value.slice(1))
        : units(value)
      if (signed !== net - units(r.planned_quantity)) invalid()
    }
    for (const entry of review.entries) {
      if (
        !['MATERIAL_ISSUE', 'MATERIAL_RETURN'].includes(entry?.fact_type) ||
        !entry.fact_no?.trim() ||
        !positiveSafeInteger(entry.occurred_at) ||
        units(entry.quantity) <= 0n
      ) {
        invalid()
      }
    }
    byItem.get(r.production_order_item_id).push({ ...r, ...review })
  }
  // 同料可用于多个部位。先按工单行隔离，再汇总各需求已经取整的计划量。
  const materials = aggregate.items.flatMap((item) => {
    const lines = byItem.get(item.id)
    if (lines.some((line) => line.bom_header_id !== item.bom_header_id)) {
      invalid()
    }
    return groupBOMMaterials(lines).map(({ key, indexes }) => {
      const parts = indexes.map((index) => lines[index])
      const sum = (field) =>
        sumBOMSourceNumbers(parts.map((part) => part[field]))
      const standard = sum('planned_quantity')
      const net = sum('net_quantity')
      const delta = parts.every((part) => part.difference !== null)
        ? compareBOMUsage(net, standard)
        : null
      const original = parts.some(
        (part) => part.original_planned_quantity != null || part.original_material_id != null
      )
      return {
        key: `${item.id}:${key}`,
        item,
        parts,
        material: parts[0],
        standard,
        net,
        delta,
        base: original
          ? null
          : sumBOMSourceNumbers(
              parts.map((part) =>
                multiplyBOMNumbers([
                  item.planned_quantity,
                  part.unit_quantity_snapshot,
                ])
              )
            ),
        issued: sum('issued_quantity'),
        returned: sum('returned_quantity'),
        approved: sum('approved_over_issue_quantity'),
        entries: parts
          .flatMap((part) => part.entries)
          .sort((a, b) => a.occurred_at - b.occurred_at),
      }
    })
  })
  return { ...aggregate, materials }
}

// 不按名称、行号或相似部位猜测替换关系；同一部位的多行同时保留。
export function compareMaterialVersions(row, frozen, active) {
  if (
    !frozen || frozen.id !== row.item.bom_header_id ||
    frozen.product_id !== row.item.product_id ||
    !Array.isArray(frozen.items)
  ) {
    invalid()
  }
  if (
    active &&
    (active.product_id !== row.item.product_id ||
      active.status !== 'ACTIVE' ||
      !Array.isArray(active.items))
  ) {
    invalid()
  }
  const source = new Map(frozen.items.map((item) => [item.id, item]))
  const groups = new Map()
  function append(part, side) {
    if (
      !part ||
      !isBOMDecimalText(part.quantity, { positive: true }) ||
      !isBOMDecimalText(part.loss_rate)
    ) {
      invalid()
    }
    const key = part.position?.trim() || ''
    if (!groups.has(key)) {
      groups.set(key, { position: key, before: [], after: [] })
    }
    groups.get(key)[side].push(part)
  }
  for (const part of row.parts) {
    const before = source.get(part.bom_item_id)
    if (
      before?.bom_header_id !== frozen.id ||
      before?.material_id !== (part.original_material_id ?? part.material_id) ||
      before.unit_id !== part.unit_id
    ) {
      invalid()
    }
  }
  // 换料只改变工单需求，不能把原物料的 BOM 单耗归给替代料。
  function collect(version, side) {
    for (const part of version.items) {
      if (part.bom_header_id !== version.id) invalid()
      if (
        part.material_id === row.material.material_id &&
        part.unit_id === row.material.unit_id
      ) {
        append(part, side)
      }
    }
  }
  collect(frozen, 'before')
  if (active) collect(active, 'after')
  return [...groups.values()]
}
