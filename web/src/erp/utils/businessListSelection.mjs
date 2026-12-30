export function sameRecordVersion(record, target) {
  return Boolean(record?.id && record.id === target?.id &&
    Number.isSafeInteger(record.version) && record.version > 0 && record.version === target.version)
}

export function currentPageRecord(rows, selection) {
  return selection?.id ? rows.find((row) => row.id === selection.id) ?? null : null
}

// 批量作业必须来自同一份已生效的余额结果。无仓库筛选时允许跨仓盘点。
export function matchesInventorySelection(rows, selected, scope) {
  return selected.length > 0 && selected.every((row) =>
    rows.includes(row) && row.warehouse_id > 0 &&
    ['warehouse_id', 'subject_id', 'lot_id', 'product_sku_id'].every((key) =>
      !scope[key] || Number(scope[key]) === Number(row[key])
    ) && (!scope.subject_type || row.subject_type === scope.subject_type)
  )
}

export function inventoryOperationDisabledReason(type, count, busy, blocked) {
  if (busy) return '当前库存作业完成后可继续'
  if (blocked) return '库存范围尚未核实，请先完成查询'
  if (!count) return '请先选择库存余额'
  if (type === 'CYCLE_COUNT') return count > 200 ? '单次盘点最多 200 行，请缩小筛选范围' : ''
  return count > 1 ? `${type === 'TRANSFER' ? '调拨' : '调整'}仅支持单条库存余额，请只保留一条选择` : ''
}
