import React from 'react'
import MaterialShortageChart from '@/common/components/diagram/MaterialShortageChart.jsx'
import { numeric20Scale6AggregateUnits } from '../../utils/numeric20Scale6.mjs'

function units(value) {
  const scaled = numeric20Scale6AggregateUnits(String(value))
  return scaled === null ? null : BigInt(scaled)
}

export default function ProductionMaterialShortage({ data }) {
  const items = data.items || []
  const restricted = data.inventory_scope === 'NONE' ||
    items.some((item) => item.issuable_quantity == null || item.shortage_quantity == null)
  const rows = items.map((item) => {
    const plan = units(item.planned_quantity)
    const remaining = units(item.remaining_quantity)
    const shortage = restricted ? null : units(item.shortage_quantity)
    // 同料不同需求行的超领不能抵扣。后端先逐行算剩余再汇总，图中仅计计划内覆盖量。
    const weights = plan > 0n && remaining !== null && remaining <= plan &&
      shortage !== null && shortage <= remaining ? {
      issued: Number(plan - remaining),
      available: Number(remaining - shortage),
      shortage: Number(shortage),
    } : null
    return {
      key: `${item.material_id}:${item.unit_id}`,
      name: [item.material_code, item.material_name].filter(Boolean).join(' · '),
      unit: item.unit_name,
      planned: item.planned_quantity,
      issued: item.issued_quantity,
      remaining: item.remaining_quantity,
      issuable: item.issuable_quantity,
      shortage: item.shortage_quantity,
      rank: shortage > 0n ? 0 : remaining > 0n ? 1 : 2,
      weights,
    }
  }).sort((a, b) => a.rank - b.rank)
  return <MaterialShortageChart rows={rows} restricted={restricted} />
}
