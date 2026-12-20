import { listInventoryTxns } from '../../../common/api/inventoryReadApi.mjs'
import { getPurchaseReceipt, listPurchaseReceipts } from '../../../common/api/purchaseReceiptReadApi.mjs'
import { requireRpcPage } from '../../../common/utils/jsonRpc.js'

export const PURCHASE_RECEIPT_SOURCE = 'PURCHASE_RECEIPT'
const PAGE_LIMIT = 20
export const validReadbackID = (value) => Number.isSafeInteger(value) && value > 0

export function readEvidencePage(data, key, check) {
  const page = requireRpcPage({ data }, key, '业务记录返回不完整，请重新核对。')
  const rows = page[key]
  if (page.offset !== 0 || rows.length !== Math.min(page.limit, page.total) ||
    rows.some((row) => !validReadbackID(row?.id) || !check(row)) || new Set(rows.map(({ id }) => id)).size !== rows.length) {
    throw new Error('业务记录与当前单据无法对应。')
  }
  return { rows, total: page.total }
}

export async function readPurchaseReceipt(value, options) {
  let id = /^[1-9]\d*$/u.test(value) ? Number(value) : 0
  if (!validReadbackID(id)) {
    const page = readEvidencePage(await listPurchaseReceipts({ keyword: value, limit: PAGE_LIMIT }, options), 'purchase_receipts', () => true)
    const exact = page.rows.filter((item) => item.receipt_no === value)
    if (exact.length !== 1) return null
    id = exact[0].id
  }
  const receipt = await getPurchaseReceipt({ id }, options)
  if (receipt?.id !== id || typeof receipt.receipt_no !== 'string' || !receipt.receipt_no || !Array.isArray(receipt.items) ||
    ![receipt.posted_lines, receipt.pending_inbound_lines].every((count) => Number.isSafeInteger(count) && count >= 0) ||
    receipt.items.some((line) => !validReadbackID(line?.id) || line.receipt_id !== id) ||
    new Set(receipt.items.map((line) => line.id)).size !== receipt.items.length) return null
  return receipt
}

export async function readPurchaseReceiptInbound(receipt, options) {
  const lineIDs = new Set(receipt.items.map(({ id }) => id))
  const query = { source_type: PURCHASE_RECEIPT_SOURCE, source_id: receipt.id, txn_type: 'IN', limit: PAGE_LIMIT }
  return readEvidencePage(await listInventoryTxns(query, options), 'inventory_txns', (row) =>
    row.source_type === query.source_type && row.source_id === query.source_id &&
    row.txn_type === query.txn_type && lineIDs.has(row.source_line_id)
  )
}
