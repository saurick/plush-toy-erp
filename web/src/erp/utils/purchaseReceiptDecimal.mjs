import {
  compareNumeric20Scale6Values,
  formatNumeric20Scale6,
  sumNumeric20Scale6Values,
} from './numeric20Scale6.mjs'

export function sumPurchaseReceiptQuantities(items = []) {
  return sumNumeric20Scale6Values(
    (Array.isArray(items) ? items : []).map((item) => item?.quantity)
  )
}

export function formatPurchaseReceiptQuantityTotal(items = []) {
  if (new Set(items.map((item) => item.unit_id)).size > 1) {
    return '按单位查看明细'
  }
  return formatNumeric20Scale6(sumPurchaseReceiptQuantities(items))
}

function receiptUnitTotals(items) {
  const groups = new Map()
  for (const item of items || []) {
    const id = Number(item?.unit_id)
    const unit = Number.isSafeInteger(id) && id > 0 ? id : 0
    if (!groups.has(unit)) groups.set(unit, [])
    groups.get(unit).push(item)
  }
  return [...groups].sort(([a], [b]) => a - b)
}

export function comparePurchaseReceiptQuantityTotals(leftItems, rightItems, order, leftID, rightID) {
  const left = receiptUnitTotals(leftItems)
  const right = receiptUnitTotals(rightItems)
  // Ant Table 在降序时反转比较结果。缺失单位的单据始终排在完整单据之后。
  const missing = Number(!left[0]?.[0]) - Number(!right[0]?.[0])
  if (missing) return order === 'descend' ? -missing : missing
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    if (left[i][0] !== right[i][0]) return left[i][0] - right[i][0]
  }
  if (left.length !== right.length) return left.length - right.length
  for (let i = 0; i < left.length; i++) {
    const result = compareNumeric20Scale6Values(
      sumPurchaseReceiptQuantities(left[i][1]),
      sumPurchaseReceiptQuantities(right[i][1])
    )
    if (result) return result
  }
  return Number(leftID || 0) - Number(rightID || 0)
}
